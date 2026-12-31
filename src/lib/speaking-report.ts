import { z } from "zod";

const coaching = z.string().trim().min(1).max(450);
const trait = z.strictObject({ score: z.int().min(0).max(5), feedback: coaching });

export const speakingReportSchema = z.strictObject({
  transcript: z.string().trim().min(1).max(5000),
  content: trait,
  pronunciation: trait,
  fluency: trait,
  nextStep: coaching,
});

export type SpeakingReport = z.infer<typeof speakingReportSchema>;

export const speakingResultSchema = z.strictObject({
  recordingId: z.string().uuid(),
  report: speakingReportSchema,
});

export type SpeakingResult = z.infer<typeof speakingResultSchema>;
