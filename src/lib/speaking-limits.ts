import { wordCount, type Kind, type Question } from "./practice";

export const MAX_SPEAKING_BYTES = 4_000_000;

export type SpeakingTiming = { prep: number; answer: number };

export function hasSpeakingPrompt(kind: Kind | undefined) {
  return kind === "repeat" || kind === "short" || kind === "situation";
}

// These tasks own prompt playback, recording and the AI check as one attempt.
export function isAutomaticSpeaking(kind: Kind | undefined) {
  return kind === "aloud" || hasSpeakingPrompt(kind);
}

// https://www.pearsonpte.com/pte-core/test-format/speaking-writing/
// Prompt playback is separate from both clocks.
export function speakingTiming(q: Pick<Question, "kind" | "passage">): SpeakingTiming {
  switch (q.kind) {
    case "aloud": {
      // Pearson's examples use 30/30 and 40/40. The word cutoff is a practice estimate.
      const seconds = wordCount(q.passage ?? "") <= 50 ? 30 : 40;
      return { prep: seconds, answer: seconds };
    }
    case "repeat":
      return { prep: 0, answer: 40 };
    case "describe":
      return { prep: 25, answer: 40 };
    case "situation":
      return { prep: 20, answer: 40 };
    case "short":
      return { prep: 0, answer: 10 };
    default:
      throw new Error("Expected a speaking question");
  }
}
