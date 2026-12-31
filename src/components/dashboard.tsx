import {
  ArrowCounterClockwise,
  ArrowRight,
  ArrowUpRight,
  BookmarkSimple,
  CalendarBlank,
  CaretDown,
  Check,
  ClockCounterClockwise,
  Fire,
  Play,
  SquaresFour,
  X,
} from "@phosphor-icons/react";
import {
  bySkill,
  countLabel,
  fromMaterial,
  graded,
  materials,
  skillNames,
  skills,
  streak,
  types,
  type Material,
  type Question,
  type Session,
  type Skill,
} from "@/lib/practice";
import { MIN_MEASURED, SCORE_GUIDE, type Counts, type Insights, type TypeInsight } from "@/lib/insights";
import type { Attempt } from "@/lib/storage";
import { Back, Brand, SkillIcon, speakingStart, type Start } from "./common";
import { isSummary } from "@/lib/summary-score";
import { writingLimit } from "@/lib/writing-timer";
import { isAutomaticSpeaking, speakingTiming } from "@/lib/speaking-limits";

export function Header({
  route,
  name,
  edit,
  attempts,
}: {
  route: string;
  name: string;
  edit: () => void;
  attempts: Attempt[];
}) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
  const links = [
    ["practice", "Practice", SquaresFour],
    ["history", "History", ClockCounterClockwise],
    ["saved", "Saved", BookmarkSimple],
  ] as const;
  const page =
    route === "history" || route.startsWith("review/") ? "history" : route === "saved" ? "saved" : "practice";
  return (
    <header className="top">
      <div className="wrap top-inner">
        <Brand />
        <nav aria-label="Main">
          {links.map(([key, label, Icon]) => (
            <a key={key} href={"#" + key} aria-current={page === key ? "page" : undefined}>
              <Icon size={19} weight={page === key ? "fill" : "regular"} />
              {label}
            </a>
          ))}
        </nav>
        <div className="account">
          <a className="streak" href="#history" title="Days in a row with a completed test">
            <Fire weight="duotone" size={21} />
            {streak(attempts)}-day streak
          </a>
          <button className="profile" onClick={edit} aria-label="Profile settings">
            <span>{initials || "P"}</span>
            <CaretDown size={14} weight="bold" />
          </button>
        </div>
      </div>
    </header>
  );
}

function CompletionBar({ counts }: { counts: Counts }) {
  const width = counts.total ? (100 * counts.completed) / counts.total : 0;
  return (
    <span className="completion-bar" aria-hidden>
      <span style={{ width: `${width}%` }} />
    </span>
  );
}

function progressLabel({ completed, remaining }: Counts) {
  return `${completed} completed · ${remaining} remaining`;
}

export function Home({
  name,
  draft,
  now,
  start,
  insights,
}: {
  name: string;
  draft: Session | null;
  now: Date | null;
  start: Start;
  insights: Insights;
}) {
  const fullTest = bySkill("mixed");
  const greeting = !now
    ? "Welcome"
    : now.getHours() < 12
      ? "Good morning"
      : now.getHours() < 18
        ? "Good afternoon"
        : "Good evening";
  const date = now?.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  return (
    <>
      <section className="hero">
        <div className="eyebrow">
          <CalendarBlank weight="regular" size={17} />
          {date || "PTE Core practice"}
        </div>
        <h1>
          {greeting}
          {name ? (
            <>
              , <em>{name.split(" ")[0]}.</em>
            </>
          ) : (
            "."
          )}
        </h1>
        <p>
          {draft
            ? draft.title + " · Question " + (draft.position + 1) + " of " + draft.ids.length
            : "Practise listening and reading at your own pace."}
        </p>
        <div className="flex hero-actions">
          {draft ? (
            <a className="primary" href="#session">
              <Play weight="fill" size={16} />
              Resume test
            </a>
          ) : (
            <button className="primary" onClick={() => start(fullTest, "Listening & reading")}>
              <Play weight="fill" size={16} />
              Start full test
            </button>
          )}
          <span>{countLabel(draft ? draft.ids.length : fullTest.length)}</span>
        </div>
      </section>

      <section className="home-section">
        <h2 className="section-head">Practice by skill</h2>
        <div className="skills">
          {skills.map((skill) => (
            <a key={skill} href={"#" + skill} className={"skill-card " + skill}>
              <h3>{skillNames[skill]}</h3>
              <span>
                {insights.bySkill[skill].completed} / {insights.bySkill[skill].total} completed
              </span>
              <CompletionBar counts={insights.bySkill[skill]} />
              <span className="art" aria-hidden />
              <span className="card-link">
                <ArrowUpRight size={19} weight="bold" />
              </span>
            </a>
          ))}
        </div>
      </section>
    </>
  );
}

function gradingLabel(pool: Question[]) {
  if (pool[0]?.skill === "speaking") return "Record and get AI feedback";
  if (pool[0]?.skill === "writing") return "AI feedback available";
  const scored = pool.filter(graded).length;
  if (pool.some(isSummary)) return `${scored} graded · AI feedback for summaries`;
  if (!scored) return "Self-review";
  return scored === pool.length ? "Auto-graded" : `${scored} graded · ${pool.length - scored} self-review`;
}

type SkillProps = {
  start: Start;
  skill: Skill;
  insights: Insights;
  material: Material;
};

function poolCounts(pool: Question[], completedIds: Set<string>): Counts {
  const completed = pool.filter((q) => completedIds.has(q.id)).length;
  return { total: pool.length, completed, remaining: pool.length - completed };
}

function TypeResults({
  questions,
  insights,
  completed,
  start,
}: {
  questions: Question[];
  insights: Insights;
  completed: number;
  start: Start;
}) {
  const seconds = questions[0] && writingLimit(questions[0]);
  if (seconds) return <div className="type-results">{seconds / 60} min each · AI feedback</div>;
  if (questions[0]?.skill === "speaking") {
    const q = questions[0];
    const { prep, answer } = speakingTiming(q);
    const prepLabel = prep ? `${prep}s prep${q.audio ? " after audio" : ""}` : "No prep after audio";
    return (
      <div className="type-results">
        {q.kind === "aloud" ? "30–40s prep · 30–40s answer" : `${prepLabel} · ${answer}s answer`}
        {isAutomaticSpeaking(q.kind) && (
          <span id={q.kind + "-start"}>
            Practice {speakingStart[q.kind]}, then records and checks your answer with AI.
          </span>
        )}
      </div>
    );
  }
  if (!questions.some(graded)) return <div className="type-results">Self-review only</div>;
  const right = questions.filter((q) => insights.correctIds.has(q.id)).length;
  const wrong = questions.filter((q) => insights.wrongIds.has(q.id));
  const selfReview = completed - right - wrong.length;
  const label = types[questions[0].kind];
  return (
    <div className="type-results">
      <span className={right > 0 ? "type-right" : undefined}>
        <Check weight="bold" aria-hidden /> {right} right
      </span>
      <span className={wrong.length > 0 ? "type-wrong" : undefined}>
        <X weight="bold" aria-hidden /> {wrong.length} wrong
      </span>
      {selfReview > 0 && <span>{selfReview} self-review</span>}
      {wrong.length > 0 && (
        <button
          className="text-btn type-retry"
          aria-label={`Retry mistakes for ${label} (${wrong.length})`}
          onClick={() => start(wrong, `Retry mistakes · ${label}`, "retry")}
        >
          <ArrowCounterClockwise weight="bold" aria-hidden /> Retry mistakes
        </button>
      )}
    </div>
  );
}

export function SkillPage({ skill, insights, start, material }: SkillProps) {
  const pool = fromMaterial(bySkill(skill), material);
  const counts = poolCounts(pool, insights.completedIds);
  const kinds = Array.from(new Set(pool.map((q) => q.kind)));
  return (
    <section className="subpage">
      <Back />
      <div className={"skill-intro " + skill}>
        <span className="art" aria-hidden />
        <h1>{skillNames[skill]}</h1>
        <p>
          {material !== "all" && materials[material] + " · "}
          {countLabel(pool.length)} · {kinds.length} question {kinds.length === 1 ? "type" : "types"} ·{" "}
          {gradingLabel(pool)}
        </p>
        <div className="skill-completion">
          {progressLabel(counts)}
          <CompletionBar counts={counts} />
        </div>
      </div>
      <div className="home-section">
        <h2 className="section-head">Question types</h2>
        <div className="rows">
          {kinds.map((k) => {
            const subset = pool.filter((q) => q.kind === k);
            const description = isAutomaticSpeaking(k) ? k + "-start" : undefined;
            const progress = poolCounts(subset, insights.completedIds);
            const points = insights.sections.find(
              (section) => section.skill === skill && section.kind === k && section.total === subset.length,
            );
            return (
              <div className={"row type-row progress-row " + skill} key={k}>
                <SkillIcon skill={skill} />
                <button
                  className="row-title"
                  aria-label={types[k]}
                  aria-describedby={description}
                  onClick={() => start(subset, types[k])}
                >
                  {types[k]}
                  {points && insights.weakest.includes(points) && (
                    <small className="practice-focus">Recommended for review</small>
                  )}
                </button>
                <div className="type-progress">
                  <div>
                    <span>{progressLabel(progress)}</span>
                    {points && points.percent !== null && (
                      <span title={`${points.earned} of ${points.possible} practice points`}>
                        {points.percent}% of points
                      </span>
                    )}
                  </div>
                  <CompletionBar counts={progress} />
                </div>
                <button
                  className="action-text"
                  aria-describedby={description}
                  onClick={() => start(subset, types[k])}
                >
                  Practice <ArrowRight />
                </button>
                <TypeResults
                  questions={subset}
                  insights={insights}
                  completed={progress.completed}
                  start={start}
                />
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function FocusType({ section }: { section: TypeInsight }) {
  return (
    <div className="focus-type">
      <a href={"#" + section.skill}>
        {section.kind !== "dropdown" && skillNames[section.skill] + " · "}
        {types[section.kind]} <ArrowUpRight aria-hidden />
      </a>
      <p>
        {section.earned} of {section.possible} points · {section.percent}%
      </p>
      <p>{section.tip}</p>
      <p className="focus-rule">
        {section.assessed.map((s) => skillNames[s]).join(" + ")} · {section.rule}
      </p>
    </div>
  );
}

export function StudyInsights({ insights }: { insights: Insights }) {
  const { sections, weakest } = insights;
  const earned = sections.reduce((total, section) => total + section.earned, 0);
  const possible = sections.reduce((total, section) => total + section.possible, 0);
  const hasMeasuredType = sections.some((section) => section.measured >= MIN_MEASURED);
  return (
    <section className="study-insights" aria-labelledby="study-title">
      <h2 className="section-head" id="study-title">
        Study progress
      </h2>
      <div className="study-overview rows">
        <div className="study-skills">
          <p>
            {insights.completed} of {countLabel(insights.total)} completed · {insights.remaining} remaining
          </p>
          {skills.map((skill) => (
            <a key={skill} href={"#" + skill} className={skill}>
              <span>
                <b>{skillNames[skill]}</b>
                {progressLabel(insights.bySkill[skill])}
                <ArrowUpRight aria-hidden />
              </span>
              <CompletionBar counts={insights.bySkill[skill]} />
            </a>
          ))}
        </div>
        <div className="study-focus">
          <h3>Where to focus</h3>
          {possible > 0 && sections.filter((s) => s.measured > 0).length > 1 && (
            <p>
              {earned} of {possible} practice points earned overall
            </p>
          )}
          {weakest.length ? (
            <>
              <FocusType section={weakest[0]} />
              {weakest.length > 1 && (
                <details>
                  <summary>More types with the same score ({weakest.length - 1})</summary>
                  {weakest.slice(1).map((section) => (
                    <FocusType section={section} key={section.skill + section.kind} />
                  ))}
                </details>
              )}
            </>
          ) : (
            <p className="focus-type">
              {hasMeasuredType
                ? "Full marks in every type with enough answers. Try another type or repeat a past test."
                : `Answer ${MIN_MEASURED} different graded questions of one type to get your first recommendation.`}
            </p>
          )}
        </div>
      </div>
      <p className="study-method">
        Each question counts once. Practice points include partial credit on your latest complete answers.
        Skips and self-review earn no score. We recommend the lowest-scoring types with at least{" "}
        {MIN_MEASURED} graded answers each. This practice estimate doesn’t predict your PTE score.{" "}
        <a href={SCORE_GUIDE} target="_blank" rel="noreferrer">
          PTE Core Score Guide (PDF) <ArrowUpRight aria-hidden />
        </a>
      </p>
    </section>
  );
}
