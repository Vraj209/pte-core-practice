import { alignWords, normalize, type Question } from "./practice";
import type { SpeakingReport } from "./speaking-report";

// Keep the original spelling and offsets so punctuation and spacing survive the comparison.
const wordPattern =
  /\[(?:unclear|inaudible|silence)\]|\d{1,3}(?:,\d{3})+|[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/giu;

function words(text: string) {
  return Array.from(text.matchAll(wordPattern), (match) => ({
    text: match[0],
    start: match.index,
    end: match.index + match[0].length,
  }));
}

type Word = ReturnType<typeof words>[number];
const key = ({ text }: Word) => (text.startsWith("[") ? "" : normalize(text.replaceAll(",", "")));

function compareReference(reference: string, spoken: Word[]) {
  const expected = words(reference);
  const diff = alignWords(expected.map(key), spoken.map(key));
  const mistakes: boolean[] = [];
  const missing: string[] = [];
  let i = 0;
  let firstMissing: Word | undefined;
  // Keep consecutive omissions together, including punctuation within a phrase.
  function finishPhrase() {
    if (firstMissing) missing.push(reference.slice(firstMissing.start, expected[i - 1].end));
    firstMissing = undefined;
  }

  for (const { state } of diff) {
    if (state === "missing") firstMissing ??= expected[i];
    else mistakes.push(state === "extra");
    if (state === "ok") finishPhrase();
    if (state !== "extra") i++;
  }
  finishPhrase();
  return { mistakes, missing };
}

export function transcriptFeedback(
  q: Pick<Question, "kind" | "answers">,
  { transcript, mistakes }: Pick<SpeakingReport, "transcript" | "mistakes">,
) {
  const spoken = words(transcript);
  const reference = q.kind === "aloud" || q.kind === "repeat" ? compareReference(q.answers[0], spoken) : null;

  // Older open-ended reports lack word annotations. A sample is only one possible response.
  if (!reference && !mistakes) {
    if (q.kind !== "short") return null;
    const answer = normalize(transcript);
    if (!q.answers[0].split(" / ").some((a) => normalize(a) === answer)) return null;
  }

  const annotated = spoken.map((word, i) => {
    const mistake = reference
      ? reference.mistakes[i]
      : mistakes?.some(({ start, end }) => word.start < end && word.end > start);
    const state = word.text.startsWith("[") ? "unclear" : mistake ? "mistake" : "correct";
    return { ...word, state };
  });
  return { words: annotated, missing: reference?.missing ?? [] };
}
