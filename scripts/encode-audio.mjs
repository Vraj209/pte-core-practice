import { Mp3Encoder } from "@breezystack/lamejs";
import { mkdirSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

const output = new URL("../public/audio/", import.meta.url);
mkdirSync(output, { recursive: true });
const sampleRate = 22_050;
let count = 0;
let duration = 0;

// Read the mono, 16-bit little-endian PCM emitted by audio.ps1.
const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of input) {
  const [id, encoded] = line.split(" ");
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error("Invalid question ID");
  const pcm = Buffer.from(encoded, "base64");
  const samples = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2);
  let peak = 0;
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  if (peak < 500 || samples.length < sampleRate / 2) throw new Error(`Empty audio for ${id}`);

  // Leave a little headroom and a short lead-in so the first word is clear.
  const audio = new Int16Array(samples.length + 4410);
  const gain = 29_000 / peak;
  for (let i = 0; i < samples.length; i++) audio[i + 4410] = samples[i] * gain;
  const encoder = new Mp3Encoder(1, sampleRate, 56);
  const chunks = [];
  for (let i = 0; i < audio.length; i += 1152) {
    chunks.push(Buffer.from(encoder.encodeBuffer(audio.subarray(i, i + 1152))));
  }
  chunks.push(Buffer.from(encoder.flush()));
  writeFileSync(new URL(`${id}.mp3`, output), Buffer.concat(chunks));
  duration += audio.length / sampleRate;
  if (++count % 25 === 0) console.log(`Encoded ${count} clips through ${id}`);
}
console.log(`Wrote ${count} clips (${Math.round(duration)} s).`);
