import { Fragment } from "react";
import { CheckCircle, Pause, XCircle } from "@phosphor-icons/react";
import type { Question } from "@/lib/practice";
import { LONG_PAUSE_MS, type PauseInterval } from "@/lib/speaking-pauses";
import type { SpeakingReport } from "@/lib/speaking-report";
import { transcriptFeedback } from "@/lib/speaking-transcript";
import styles from "./speaking.module.css";

function PauseMarker({ startMs, durationMs }: PauseInterval) {
  const long = durationMs >= LONG_PAUSE_MS;
  const label = long ? "Long pause" : "Extra pause";
  const seconds = (durationMs / 1000).toFixed(!long && durationMs >= LONG_PAUSE_MS - 50 ? 2 : 1);
  const position = (startMs / 1000).toFixed(1);
  return (
    <span
      className={styles.pause}
      data-pause={long ? "long" : "extra"}
      role="note"
      aria-label={`${label} of ${seconds} seconds at ${position} seconds`}
      title={`Starts ${position} seconds into your recording`}
    >
      <Pause aria-hidden weight="fill" />
      {label} {seconds}s
    </span>
  );
}

export function SpeakingTranscript({ q, report }: { q: Question; report: SpeakingReport }) {
  const { transcript } = report;
  const feedback = transcriptFeedback(q, report);
  const correct = feedback?.words.filter((w) => w.state === "correct").length;
  const mistakes = feedback?.words.filter((w) => w.state === "mistake").length;
  const missing = feedback?.missing.join(" … ");

  // A segment can start with a quotation mark. Insert the pause before that punctuation.
  function betweenWords(from: number, to: number) {
    const pause = report.pauses?.find(({ before }) => before > from && before <= to);
    if (!pause) return transcript.slice(from, to);
    return (
      <>
        {transcript.slice(from, pause.before)}
        <PauseMarker {...pause} />
        {transcript.slice(pause.before, to)}
      </>
    );
  }

  return (
    <div>
      <div className={styles.transcriptHeader}>
        <strong>Your transcript</strong>
        {feedback && (
          <div className={styles.wordCounts}>
            {!!correct && (
              <span className="good-text">
                <CheckCircle aria-hidden weight="fill" /> {correct} correct
              </span>
            )}
            {!!mistakes && (
              <span className="bad-text">
                <XCircle aria-hidden weight="fill" /> {mistakes} {mistakes === 1 ? "mistake" : "mistakes"}
              </span>
            )}
          </div>
        )}
      </div>
      <p className={styles.transcript}>
        {feedback ? (
          <>
            {feedback.words.map(({ text, state, start }, i, words) => (
              <Fragment key={start}>
                {betweenWords(words[i - 1]?.end ?? 0, start)}
                {state === "mistake" ? (
                  <mark className="bad-text" aria-roledescription="mistake">
                    {text}
                  </mark>
                ) : (
                  <span className={state === "correct" ? "good-text" : "muted"}>{text}</span>
                )}
              </Fragment>
            ))}
            {transcript.slice(feedback.words.at(-1)?.end ?? 0)}
          </>
        ) : (
          transcript
        )}
      </p>
      {missing && (
        <details className={styles.missing} open={missing.length <= 100}>
          <summary>Missing from your transcript</summary>
          <p className="bad-text">{missing}</p>
        </details>
      )}
    </div>
  );
}
