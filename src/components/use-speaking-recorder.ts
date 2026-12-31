import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { MAX_SPEAKING_BYTES, type SpeakingTiming } from "@/lib/speaking-limits";

export type RecordingMode = "record" | "timer";

type Options = {
  locked: boolean;
  onReady: (audio: Blob) => void;
  timing: SpeakingTiming;
  prompt?: React.RefObject<HTMLAudioElement | null>;
};

type Phase = "idle" | "requesting" | "listening" | "preparing" | "answering" | "stopping" | "finished";

type Capture = {
  stream?: MediaStream;
  recorder?: MediaRecorder;
  prompt?: HTMLAudioElement;
  listeners: AbortController;
  cue?: AudioContext;
  tick?: number;
  skipPrep?: () => void;
  expired?: boolean;
  stopping?: boolean;
};

const formats = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus", "audio/ogg"];

// Play the cue in the last fraction of prep, before audio capture begins.
function scheduleTone(context: AudioContext, prep: number) {
  const tone = context.createOscillator();
  const volume = context.createGain();
  const start = context.currentTime + prep - 0.2;
  tone.frequency.value = 740;
  volume.gain.setValueAtTime(0, start);
  volume.gain.linearRampToValueAtTime(0.12, start + 0.01);
  volume.gain.linearRampToValueAtTime(0, start + 0.15);
  tone.connect(volume).connect(context.destination);
  tone.start(start);
  tone.stop(start + 0.15);
}

function release(capture: Capture) {
  window.clearTimeout(capture.tick);
  capture.listeners.abort();
  capture.prompt?.pause();
  void capture.cue?.close();
  capture.cue = undefined;
  const recorder = capture.recorder;
  if (recorder && recorder.state !== "inactive") recorder.stop();
  capture.stream?.getTracks().forEach((track) => track.stop());
  capture.stream = undefined;
}

export function useSpeakingRecorder({ locked, onReady, prompt, timing }: Options) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [remaining, setRemaining] = useState(0);
  const [timerOnly, setTimerOnly] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{ audio: Blob; url: string }>();
  const active = useRef<Capture | null>(null);
  const ready = useRef<Options["onReady"] | null>(null);

  const cancel = useCallback(() => {
    const capture = active.current;
    active.current = null;
    if (capture) release(capture);
  }, []);

  useLayoutEffect(() => {
    ready.current = locked ? null : onReady;
    if (locked && active.current) {
      cancel();
      setPhase("idle");
    }
  }, [locked, onReady, cancel]);

  useLayoutEffect(() => cancel, [cancel]);
  useLayoutEffect(() => {
    if (preview) return () => URL.revokeObjectURL(preview.url);
  }, [preview]);

  function stop(expired = false) {
    const capture = active.current;
    if (!capture || capture.stopping) return;
    if (!capture.recorder || capture.recorder.state === "inactive") {
      cancel();
      setPhase(expired ? "finished" : "idle");
      return;
    }
    capture.stopping = true;
    capture.expired = expired;
    setPhase("stopping");
    // Keep this capture current until the final dataavailable and stop events arrive.
    release(capture);
  }

  async function start(mode: RecordingMode) {
    if (!ready.current || active.current) return;
    const capture: Capture = { listeners: new AbortController() };
    active.current = capture;
    setTimerOnly(mode === "timer");
    setError("");
    document.querySelectorAll("audio").forEach((audio) => audio.pause());
    if (timing.prep && typeof AudioContext !== "undefined") {
      try {
        capture.cue = new AudioContext();
      } catch {
        // The visual countdown also works without Web Audio.
      }
    }

    function fail(error: string) {
      if (active.current !== capture) return;
      cancel();
      setError(error);
      setPhase("idle");
    }

    function countdown(seconds: number, done: () => void) {
      const end = performance.now() + seconds * 1000;
      function tick() {
        if (active.current !== capture || capture.stopping) return;
        const left = end - performance.now();
        setRemaining(Math.max(0, Math.ceil(left / 1000)));
        if (left <= 0) return done();
        capture.tick = window.setTimeout(tick, Math.ceil(left % 1000 || 1000));
      }
      tick();
    }

    function answer() {
      if (active.current !== capture) return;
      window.clearTimeout(capture.tick);
      capture.skipPrep = undefined;
      void capture.cue?.close();
      capture.cue = undefined;
      try {
        capture.stream?.getAudioTracks().forEach((track) => (track.enabled = true));
        capture.recorder?.start(1000);
      } catch {
        return fail("Recording failed. Check your microphone and try again.");
      }
      setPhase("answering");
      countdown(timing.answer, () => stop(true));
    }

    function prepare() {
      if (active.current !== capture) return;
      if (!timing.prep) return answer();
      setPhase("preparing");
      if (capture.cue) scheduleTone(capture.cue, timing.prep);
      capture.skipPrep = answer;
      countdown(timing.prep, answer);
    }

    function begin() {
      if (!prompt) return prepare();
      const audio = prompt.current;
      if (!audio) return fail("The audio prompt is unavailable. Please try again.");
      capture.prompt = audio;
      setPhase("listening");
      // The player reports media errors. A blocked play() can reject without a media error.
      const failed = () => fail(audio.error ? "" : "The prompt couldn’t play. Please try again.");
      const options = { once: true, signal: capture.listeners.signal };
      audio.addEventListener("ended", prepare, options);
      audio.addEventListener("error", failed, options);
      if (audio.error) audio.load();
      audio.currentTime = 0;
      void audio.play().catch(failed);
    }

    if (mode === "timer") return begin();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined")
      return fail("Recording requires a supported browser on HTTPS or localhost.");
    setPhase("requesting");
    try {
      const mimeType = formats.find((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType) return fail("This browser cannot record a supported audio format.");
      capture.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: { ideal: 1 } } });
      // A permission request can outlive the question or a cancelled recording.
      if (active.current !== capture) return release(capture);
      // Resolve permission first. Only enable the microphone for the answer window.
      capture.stream.getAudioTracks().forEach((track) => (track.enabled = false));
      const recorder = (capture.recorder = new MediaRecorder(capture.stream, {
        mimeType,
        audioBitsPerSecond: 64_000,
      }));
      const chunks: Blob[] = [];
      let bytes = 0;

      recorder.ondataavailable = ({ data }) => {
        if (active.current !== capture || !data.size) return;
        bytes += data.size;
        if (bytes > MAX_SPEAKING_BYTES) return fail("Recording too large. Try a shorter response.");
        chunks.push(data);
      };
      recorder.onerror = () => fail("Recording failed. Check your microphone and try again.");
      recorder.onstop = () => {
        if (active.current !== capture) return;
        if (!capture.stopping)
          return fail("Recording stopped unexpectedly. Check your microphone and try again.");
        if (!bytes) return fail("No audio was captured. Please record again.");
        cancel();
        const audio = new Blob(chunks, { type: mimeType.split(";")[0] });
        setPreview({ audio, url: URL.createObjectURL(audio) });
        setPhase(capture.expired ? "finished" : "idle");
        ready.current?.(audio);
      };
      begin();
    } catch (error) {
      fail(
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "Microphone access was denied. Allow access in your browser and try again."
          : "Microphone unavailable. Check your device and try again.",
      );
    }
  }

  const busy = phase !== "idle" && phase !== "finished";
  return {
    phase,
    remaining,
    timerOnly,
    busy,
    error,
    audio: preview?.audio,
    url: preview?.url,
    start,
    stop: () => stop(),
    discard: () => {
      cancel();
      setPhase("idle");
    },
    skipPrep: () => active.current?.skipPrep?.(),
  };
}
