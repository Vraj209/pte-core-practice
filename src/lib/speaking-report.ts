import { z } from "zod";
import { EXTRA_PAUSE_MS, MAX_PAUSES, MAX_RECORDING_MS, type PauseInterval } from "./speaking-pauses";

const coaching = z.string().trim().min(1).max(450);
const trait = z.strictObject({ score: z.int().min(0).max(5), feedback: coaching });

export const plainSpeakingReportSchema = z.strictObject({
  transcript: z.string().trim().min(1).max(5000),
  content: trait,
  pronunciation: trait,
  fluency: trait,
  nextStep: coaching,
});

const interval = z.strictObject({
  startMs: z.int().positive(),
  durationMs: z.int().min(EXTRA_PAUSE_MS),
});

function validTiming(intervals: PauseInterval[]) {
  return intervals.every(({ startMs, durationMs }, i) => {
    const previous = intervals[i - 1];
    return (
      startMs + durationMs <= MAX_RECORDING_MS &&
      (!previous || startMs > previous.startMs + previous.durationMs)
    );
  });
}

export const pauseIntervalsSchema = z.array(interval).max(MAX_PAUSES).refine(validTiming);

// Offsets are UTF-16 indices into the saved transcript. Older reports have no annotations.
const mistake = z.strictObject({ start: z.int().nonnegative(), end: z.int().positive() });
const pause = interval.extend({ before: z.int().positive() });
export const speakingReportSchema = plainSpeakingReportSchema
  .extend({
    mistakes: z.array(mistake).max(256).optional(),
    pauses: z.array(pause).max(MAX_PAUSES).refine(validTiming).optional(),
  })
  .refine(({ transcript, pauses = [] }) =>
    pauses.every(
      ({ before }, i) =>
        before < transcript.length &&
        /\s/.test(transcript[before - 1]) &&
        /\S/.test(transcript[before]) &&
        (i === 0 || before > pauses[i - 1].before),
    ),
  )
  .refine(({ transcript, mistakes = [] }) =>
    mistakes.every(
      ({ start, end }, i) =>
        start < end && end <= transcript.length && (i === 0 || start >= mistakes[i - 1].end),
    ),
  );

export type SpeakingReport = z.infer<typeof speakingReportSchema>;

export const speakingResultSchema = z.strictObject({
  recordingId: z.string().uuid(),
  report: speakingReportSchema,
});

export type SpeakingResult = z.infer<typeof speakingResultSchema>;
