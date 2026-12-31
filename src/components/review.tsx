import { useRef, useState } from "react";
import {
  ArrowCounterClockwise,
  ArrowLeft,
  ArrowRight,
  BookmarkSimple,
  CaretRight,
  ClockCounterClockwise,
  PencilSimple,
} from "@phosphor-icons/react";
import {
  completed,
  countLabel,
  emailLength,
  index,
  score,
  skillNames,
  time,
  types,
  type Question,
  type Session,
} from "@/lib/practice";
import { speakingFocus } from "@/lib/speaking-focus";
import type { Attempt } from "@/lib/storage";
import { Back, Save, SkillIcon, type BookmarkProps, type Start } from "./common";
import { Dropdown } from "./dropdown";
import { CheckedBlanks, Feedback, Player } from "./exercise";
import { EmailReport, SummaryReport } from "./email-report";
import { summaryMax, summaryTotal } from "@/lib/summary-score";
import { SpeakingReport } from "./speaking";
import { SpeakingFocus } from "./speaking-focus";
import { emailTotal } from "@/lib/email-score";
import { StudyInsights } from "./dashboard";
import type { Insights } from "@/lib/insights";

const date = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

function reviewLabel(attempt: Attempt) {
  let points = 0,
    possible = 0;
  for (const { emailResult, summaryResult } of attempt.items) {
    if (emailResult) {
      points += emailTotal(emailResult);
      possible += 15;
    } else if (summaryResult) {
      points += summaryTotal(summaryResult);
      possible += summaryMax(summaryResult.kind);
    }
  }
  if (!possible)
    return attempt.items.some((item) => item.speakingResult) ? "Speaking feedback" : "Self-review";
  return points + "/" + possible + " practice points";
}

function Empty({ saved = false }: { saved?: boolean }) {
  return (
    <div className="empty">
      {saved ? <BookmarkSimple size={40} /> : <ClockCounterClockwise size={40} />}
      <h2>{saved ? "No saved questions yet" : "No completed tests yet"}</h2>
      <p>
        {saved
          ? "Use the bookmark on a question to save it for later."
          : "Finish a test to see your answers and scores here."}
      </p>
      <a className="primary" href="#practice">
        Practice <ArrowRight />
      </a>
    </div>
  );
}

export function History({
  attempts,
  draft,
  start,
  insights,
}: {
  attempts: Attempt[];
  draft: Session | null;
  start: Start;
  insights: Insights;
}) {
  const wrong = [...insights.wrongIds].map((id) => index.get(id)!);
  const speaking = speakingFocus(attempts, draft);
  const points = attempts.map(score);
  const total = points.reduce((sum, a) => sum + a.total, 0);
  const right = points.reduce((sum, a) => sum + a.right, 0);
  return (
    <section className="subpage">
      <div className="section-head page-title">
        <h1>History</h1>
        {!!wrong.length && (
          <button className="primary" onClick={() => start(wrong, "Previous mistakes")}>
            Retry mistakes ({wrong.length}) <ArrowRight />
          </button>
        )}
      </div>
      <StudyInsights insights={insights} />
      {!!speaking.length && <SpeakingFocus scores={speaking} start={start} />}
      {draft?.checked.some((id) => draft.speakingResults?.[id]) && (
        <a className="secondary" href="#session">
          Resume test <ArrowRight />
        </a>
      )}
      {!attempts.length && !speaking.length && <Empty />}
      {!!attempts.length && (
        <>
          <div className="stats">
            <span>
              <b>{attempts.length}</b>Tests taken
            </span>
            <span>
              <b>{insights.completed}</b>Questions completed
            </span>
            <span>
              <b>{total ? Math.round((100 * right) / total) + "%" : "—"}</b>
              Graded accuracy
            </span>
            <span>
              <b>{time(attempts.reduce((sum, a) => sum + a.seconds, 0))}</b>Time spent
            </span>
          </div>
          <h2>Past attempts</h2>
          <div className="rows">
            {attempts.map((a, i) => (
              <a key={a.id} className="row history-row" href={"#review/" + a.id}>
                <SkillIcon skill={a.skill} />
                <span className="row-title">
                  {a.title}
                  <small>{date(a.completedAt)}</small>
                </span>
                <span className="row-meta">{countLabel(a.items.length)}</span>
                <span className="row-meta">{time(a.seconds)}</span>
                <strong>
                  {points[i].total ? points[i].right + "/" + points[i].total + " correct" : reviewLabel(a)}
                </strong>
                <CaretRight />
              </a>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

export function Saved({ start, ...props }: BookmarkProps & { start: Start }) {
  const qs = props.bookmarks.map((id) => index.get(id)!).filter(Boolean);
  return (
    <section className="subpage">
      <div className="section-head page-title">
        <h1>Saved questions</h1>
        {!!qs.length && (
          <button className="primary" onClick={() => start(qs, "Saved test")}>
            Test saved ({qs.length}) <ArrowRight />
          </button>
        )}
      </div>
      {!qs.length ? (
        <Empty saved />
      ) : (
        <div className="rows">
          {qs.map((q) => (
            <div className="row saved-row" key={q.id}>
              <SkillIcon skill={q.skill} />
              <button className="row-title" onClick={() => start([q], types[q.kind])}>
                {q.title}
                <small>
                  {skillNames[q.skill]} · {types[q.kind]}
                </small>
              </button>
              <button className="action-text" onClick={() => start([q], types[q.kind])}>
                Practice <ArrowRight />
              </button>
              <Save {...props} q={q} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Context({ q, value }: { q: Question; value: string[] }) {
  return (
    <>
      {q.prompt && <p className="prompt">{q.prompt}</p>}
      {q.points && (
        <ul className="email-points">
          {q.points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      )}
      {q.section === "email" && emailLength(q) && <p className="muted">{emailLength(q)}</p>}
      {q.passage && (
        <details className="review-context">
          <summary>View passage</summary>
          {!q.suggested && (q.kind === "blanks" || q.kind === "dropdown") ? (
            <div className="passage blanks">
              <CheckedBlanks q={q} value={value} />
            </div>
          ) : (
            <p>{q.passage}</p>
          )}
        </details>
      )}
      {q.image && <img className="question-image" src={q.image} alt={q.title} />}
      {q.audio && <Player q={q} />}
    </>
  );
}

const answersPerPage = 10;

export function Review({
  attempt: a,
  start,
  syncStatus,
  accountId,
  ...save
}: BookmarkProps & {
  attempt: Attempt;
  start: Start;
  syncStatus: string;
  accountId: string;
}) {
  const [errors, setErrors] = useState(false);
  const [page, setPage] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const points = score(a);
  const entries = a.items.flatMap((item, i) => {
    const q = index.get(item.questionId);
    if (!q) return [];
    const reviewed = item.expected ? { ...q, answers: item.expected } : q;
    return [{ item, q, reviewed, number: i + 1 }];
  });
  const removed = a.items.length - entries.length;
  const missed = entries.filter(({ item }) => item.correct === false);
  const retryable = missed.filter(({ q, item }) => completed(q, item.response));
  const results = errors ? missed : entries;
  const pages = Math.ceil(results.length / answersPerPage);
  const offset = page * answersPerPage;
  const visible = results.slice(offset, offset + answersPerPage);

  function filterAnswers(incorrectOnly: boolean) {
    setErrors(incorrectOnly);
    setPage(0);
  }

  function changePage(next: number) {
    setPage(next);
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: "start" });
  }

  return (
    <section className="subpage review">
      <Back to="history">History</Back>
      <div className="summary">
        <div className="overline">{a.title}</div>
        <h1>
          {points.total ? (
            <>
              {points.right} of {points.total} correct <em>{points.percent}%</em>
            </>
          ) : (
            reviewLabel(a)
          )}
        </h1>
        <p>
          {countLabel(a.items.length)}
          {points.total > 0 &&
            points.total < a.items.length &&
            " · " + (a.items.length - points.total) + " self-review"}
          {" · "}
          {time(a.seconds)} elapsed · {date(a.completedAt)} · <span role="status">{syncStatus}</span>
        </p>
        <div className="flex">
          {!!retryable.length && (
            <button
              className="primary"
              onClick={() =>
                start(
                  retryable.map(({ q }) => q),
                  "Retry mistakes",
                )
              }
            >
              Retry mistakes ({retryable.length}) <ArrowRight />
            </button>
          )}
          {!!entries.length && (
            <button
              className={retryable.length ? "secondary" : "primary"}
              onClick={() =>
                start(
                  entries.map(({ q }) => q),
                  a.title,
                )
              }
            >
              <ArrowCounterClockwise />
              Retake test
            </button>
          )}
          <a className="text-btn" href="#practice">
            Done
          </a>
        </div>
      </div>
      <div className="section-head sets-head">
        <h2 ref={heading} tabIndex={-1}>
          Answer review
        </h2>
        {!!points.total && !!entries.length && (
          <div className="segmented">
            <button aria-pressed={!errors} onClick={() => filterAnswers(false)}>
              All ({entries.length})
            </button>
            <button aria-pressed={errors} onClick={() => filterAnswers(true)}>
              Incorrect ({missed.length})
            </button>
          </div>
        )}
      </div>
      {removed > 0 && (
        <p className="muted">
          {countLabel(removed)} from this attempt {removed === 1 ? "is" : "are"} no longer available for
          review or retakes.
        </p>
      )}
      {pages > 1 && (
        <div className="section-head sets-head">
          <span className="muted" role="status">
            Showing {offset + 1}–{offset + visible.length} of {results.length}
          </span>
          <Dropdown
            label="Review page"
            value={page}
            onChange={changePage}
            options={Array.from({ length: pages }, (_, i) => ({
              value: i,
              label: `Page ${i + 1} of ${pages}`,
              searchLabel: String(i + 1),
            }))}
          />
        </div>
      )}
      {errors && !missed.length && (
        <p>{removed ? "No incorrect answers among the available questions." : "Every answer was correct."}</p>
      )}
      {visible.map(({ item, q, reviewed, number }) => (
        <article key={q.id} className="paper review-item">
          <div className="section-head">
            <div>
              <div className="overline">
                {number} · {skillNames[q.skill]} · {types[q.kind]}
              </div>
              <h3>{q.title}</h3>
            </div>
            <Save q={q} {...save} />
          </div>
          <Context q={reviewed} value={item.response} />
          {q.skill === "speaking" &&
            (item.speakingResult ? (
              <SpeakingReport q={q} accountId={accountId} result={item.speakingResult} />
            ) : (
              <p className="muted">{item.response[0] || "No response"}</p>
            ))}
          {item.emailResult && <EmailReport result={item.emailResult} q={q} />}
          {item.summaryResult && <SummaryReport result={item.summaryResult} q={q} />}
          <Feedback q={reviewed} value={item.response} verdict={item.correct} />
          <button className="text-btn" onClick={() => start([q], types[q.kind])}>
            <PencilSimple />
            Practise again
          </button>
        </article>
      ))}
      {pages > 1 && (
        <div className="section-head" role="group" aria-label="Review navigation">
          <button className="secondary" disabled={page === 0} onClick={() => changePage(page - 1)}>
            <ArrowLeft /> Previous
          </button>
          <button className="secondary" disabled={page + 1 === pages} onClick={() => changePage(page + 1)}>
            Next <ArrowRight />
          </button>
        </div>
      )}
    </section>
  );
}
