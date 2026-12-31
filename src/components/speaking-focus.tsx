import { ArrowRight } from "@phosphor-icons/react";
import type { speakingFocus } from "@/lib/speaking-focus";
import type { Start } from "./common";
import styles from "./speaking-focus.module.css";

type Scores = ReturnType<typeof speakingFocus>;
const points = (value: number) => value.toFixed(1) + "/5";

export function SpeakingFocus({ scores, start }: { scores: Scores; start: Start }) {
  const first = scores.slice(0, 3);
  const rest = scores.slice(3);

  function row({ question, count, average, latest, weakest, weakestAverage, nextStep }: Scores[number]) {
    return (
      <div className={styles.item} key={question.id}>
        <div className="row-title">
          {question.title}
          <small>
            {question.source} · {count} {count === 1 ? "recording" : "recordings"}
          </small>
        </div>
        <div className={styles.score}>
          <b>{points(average)}</b> average
          {count > 1 && <div>Latest {points(latest)}</div>}
        </div>
        <button
          className="action-text"
          aria-label={"Practise " + question.title}
          onClick={() => start([question], question.source, "retry")}
        >
          Practise <ArrowRight aria-hidden />
        </button>
        <p className={styles.tip}>
          {weakestAverage < average && (
            <b>
              {weakest.join(" & ")} {points(weakestAverage)} ·{" "}
            </b>
          )}
          {nextStep}
        </p>
      </div>
    );
  }

  return (
    <section className={"speaking " + styles.focus} aria-labelledby="speaking-scores">
      <div className="section-head sets-head">
        <div>
          <h2 id="speaking-scores" tabIndex={-1}>
            Speaking scores
          </h2>
          <p className="muted">Questions ranked by average AI score across recordings, lowest first.</p>
        </div>
        {first.length === 3 && first[2].average < 5 && (
          <button
            className="secondary"
            onClick={() =>
              start(
                first.map((entry) => entry.question),
                "Speaking practice",
                "retry",
              )
            }
          >
            Practise lowest 3 <ArrowRight aria-hidden />
          </button>
        )}
      </div>
      <div className="rows">
        {first.map(row)}
        {!!rest.length && (
          <details>
            <summary>More speaking questions ({rest.length})</summary>
            {rest.map(row)}
          </details>
        )}
      </div>
    </section>
  );
}
