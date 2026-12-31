import assert from "node:assert/strict";
import { test } from "node:test";
import { detectPauses, EXTRA_PAUSE_MS, LONG_PAUSE_MS, recordingPauses } from "../src/lib/speaking-pauses";

const rate = 16_000;
const samplesPerMs = rate / 1000;
function recording(durationMs: number, background = 0) {
  const samples = new Float32Array(durationMs * samplesPerMs);
  function sound(start: number, duration: number, amplitude = 0.1) {
    for (let i = start * samplesPerMs; i < (start + duration) * samplesPerMs; i++)
      samples[i] += amplitude * Math.sin((2 * Math.PI * 200 * i) / rate);
  }
  if (background) sound(0, durationMs, background);
  return { samples, sound };
}

test("reports only internal gaps at or above the extra and long pause boundaries", () => {
  const { samples, sound } = recording(9000);
  sound(1000, 200);
  sound(1990, 210); // 790 ms is below the threshold.
  sound(3000, 400);
  sound(5400, 300);
  assert.deepEqual(detectPauses(samples, rate), [
    { startMs: 2200, durationMs: EXTRA_PAUSE_MS },
    { startMs: 3400, durationMs: LONG_PAUSE_MS },
  ]);
});

test("a steady background hum and isolated clicks do not create or split pauses", () => {
  const { samples, sound } = recording(7500, 0.005);
  sound(30, 10, 0.8);
  sound(1300, 400, 0.03);
  sound(2500, 20, 0.8);
  sound(3900, 500);
  sound(6000, 10, 0.8);
  assert.deepEqual(detectPauses(samples, rate), [{ startMs: 1700, durationMs: 2200 }]);
});

test("silence, continuous sound, and a single utterance have no internal pause", () => {
  const { samples, sound } = recording(5000);
  assert.deepEqual(detectPauses(samples, rate), []);
  sound(1500, 500);
  assert.deepEqual(detectPauses(samples, rate), []);
  assert.deepEqual(detectPauses(recording(5000, 0.1).samples, rate), []);
});

test("pause detection stays within the recording and interval limits", () => {
  const { samples, sound } = recording(50_000);
  for (let i = 0; i < 49_000; i += 870) sound(i, 70);
  const pauses = detectPauses(samples, rate);
  assert.equal(pauses.length, 50);
  assert.ok(pauses.every((p) => p.startMs + p.durationMs <= 45_000));
  const tail = recording(50_000);
  tail.sound(1000, 500);
  tail.sound(46_000, 500);
  assert.deepEqual(detectPauses(tail.samples, rate), []);
});

test("an unsupported recording cannot interrupt the speaking check", async () => {
  assert.deepEqual(await recordingPauses(new Blob(["unsupported"])), []);
});
