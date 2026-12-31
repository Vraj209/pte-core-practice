export const EXTRA_PAUSE_MS = 800;
export const LONG_PAUSE_MS = 2000;
export const MAX_PAUSES = 50;
export const MAX_RECORDING_MS = 45_000;
export type PauseInterval = { startMs: number; durationMs: number };

const frameMs = 10;
const minSpeechFrames = 60 / frameMs;

export function detectPauses(samples: Float32Array, sampleRate: number): PauseInterval[] {
  const frames = Math.floor(Math.min(MAX_RECORDING_MS, (samples.length * 1000) / sampleRate) / frameMs);
  if (frames * frameMs < EXTRA_PAUSE_MS) return [];

  const levels = new Float32Array(frames);
  let start = 0;
  for (let i = 0; i < frames; i++) {
    const end = Math.round(((i + 1) * frameMs * sampleRate) / 1000);
    let sum = 0;
    for (let j = start; j < end; j++) sum += samples[j] ** 2;
    levels[i] = Math.sqrt(sum / (end - start));
    start = end;
  }

  // Adapt to microphone gain and steady background noise without relying on a single peak.
  const sorted = levels.slice().sort();
  const quiet = sorted[Math.floor(frames * 0.01)];
  const loud = sorted[Math.floor(frames * 0.95)];
  const threshold = Math.max(0.001, quiet * 2.5, loud * 0.05);
  const pauses: PauseInterval[] = [];
  let speechFrames = 0;
  let lastSpeechEnd = 0;
  for (let i = 0; i < frames && pauses.length < MAX_PAUSES; i++) {
    // Require 60 ms of sustained sound on both sides. A click cannot split a pause.
    speechFrames = levels[i] >= threshold ? speechFrames + 1 : 0;
    if (speechFrames < minSpeechFrames) continue;
    const endMs = (i + 1) * frameMs;
    if (speechFrames === minSpeechFrames && lastSpeechEnd) {
      const durationMs = endMs - speechFrames * frameMs - lastSpeechEnd;
      if (durationMs >= EXTRA_PAUSE_MS) pauses.push({ startMs: lastSpeechEnd, durationMs });
    }
    lastSpeechEnd = endMs;
  }
  return pauses;
}

export async function recordingPauses(audio: Blob): Promise<PauseInterval[]> {
  try {
    const context = new OfflineAudioContext(1, 1, 16_000);
    const decoded = await context.decodeAudioData(await audio.arrayBuffer());
    return detectPauses(decoded.getChannelData(0), decoded.sampleRate);
  } catch {
    // Some browsers can record a format they cannot decode with Web Audio.
    return [];
  }
}
