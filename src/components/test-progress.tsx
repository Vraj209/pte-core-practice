import { memo, useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  BookOpen,
  CaretDown,
  CheckCircle,
  CircleDashed,
  ListNumbers,
  Timer,
  XCircle,
} from "@phosphor-icons/react";
import { time, type sessionProgress } from "@/lib/practice";

type PanelProps = {
  progress: ReturnType<typeof sessionProgress>;
  position: number;
  move: (i: number) => void;
  timeLeft?: number;
  timerLabel: "Email" | "Summary";
  checking: boolean;
  showAnswered: boolean;
};
const descriptions = {
  correct: "correct",
  incorrect: "incorrect",
  self: "self-review",
  partial: "in progress",
  unanswered: "unanswered",
};

// Keep the hundreds of buttons stable while the timer runs or the user types.
type NumberProps = { states: PanelProps["progress"]["states"]; position: number };
const Numbers = memo(
  function Numbers({ states, position }: NumberProps) {
    return states.map((state, i) => {
      const label = "Question " + (i + 1) + ", " + descriptions[state];
      return (
        <button
          key={i}
          value={i}
          data-state={state}
          aria-label={label}
          title={label}
          aria-current={position === i ? "step" : undefined}
          tabIndex={position === i ? 0 : -1}
        >
          {i + 1}
        </button>
      );
    });
  },
  (prev, next) =>
    prev.position === next.position &&
    prev.states.length === next.states.length &&
    prev.states.every((state, i) => state === next.states[i]),
);

export function TestProgress({
  progress,
  position,
  move,
  timeLeft,
  timerLabel,
  checking,
  showAnswered,
}: PanelProps) {
  const { counts, states, gradable } = progress;
  const total = states.length;
  const done = total - counts.remaining;
  const [open, setOpen] = useState(false);
  const grid = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const list = grid.current;
    const active = list?.children[position] as HTMLElement | undefined;
    if (!list || !active) return;
    const reveal = () => {
      if (!list.clientHeight) return;
      const top = active.offsetTop - 5;
      const bottom = top + active.offsetHeight + 10;
      if (top < list.scrollTop || bottom > list.scrollTop + list.clientHeight) {
        list.scrollTop = (top + bottom - list.clientHeight) / 2;
      }
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(list);
    return () => observer.disconnect();
  }, [position]);

  // Tab skips the rest of a long grid. Arrow keys explore it without leaving the current exercise.
  function browse(event: KeyboardEvent<HTMLDivElement>) {
    const list = event.currentTarget;
    const current = Number((event.target as HTMLButtonElement).value);
    const columns = getComputedStyle(list).gridTemplateColumns.split(" ").length;
    const target: Record<string, number> = {
      ArrowLeft: current - 1,
      ArrowRight: current + 1,
      ArrowUp: current - columns,
      ArrowDown: current + columns,
      Home: 0,
      End: total - 1,
    };
    if (!(event.key in target)) return;
    event.preventDefault();
    (list.children[target[event.key]] as HTMLElement | undefined)?.focus();
  }

  return (
    <aside className="test-progress" aria-label="Test progress">
      <div className="progress-top">
        <h2>Questions</h2>
        <span>
          {done} of {total} done
        </span>
        <button
          aria-label="Question list"
          aria-expanded={open}
          aria-controls="numbers"
          onClick={() => setOpen(!open)}
        >
          <ListNumbers size={18} /> Questions <CaretDown size={14} weight="bold" />
        </button>
      </div>
      <progress value={done} max={total} aria-label="Questions completed" />
      {timeLeft !== undefined && (
        <div
          className="writing-timer"
          role="timer"
          aria-label={"Time left for this " + timerLabel.toLowerCase()}
          data-urgent={timeLeft <= 60}
        >
          <Timer size={19} aria-hidden />
          {timerLabel} time left
          <b>{time(timeLeft)}</b>
        </div>
      )}
      <div className="test-counts" role="status" aria-atomic="true">
        {gradable > 0 && (
          <>
            <span className="tally-correct">
              <CheckCircle weight="fill" />
              Correct <b>{counts.correct}</b>
            </span>
            <span className="tally-incorrect">
              <XCircle weight="fill" />
              Incorrect <b>{counts.incorrect}</b>
            </span>
          </>
        )}
        {gradable < total && (
          <span className="tally-self">
            <BookOpen weight="duotone" />
            {showAnswered ? "Answered" : "Self-review"} <b>{counts.self}</b>
          </span>
        )}
        <span className="tally-remaining">
          <CircleDashed weight="bold" />
          Remaining <b>{counts.remaining}</b>
        </span>
      </div>
      <div
        id="numbers"
        className="question-grid"
        inert={checking}
        ref={grid}
        role="group"
        aria-label="Go to question"
        data-open={open}
        onKeyDown={browse}
        onClick={(event) => {
          if (!(event.target instanceof HTMLButtonElement)) return;
          const i = Number(event.target.value);
          setOpen(false);
          if (i !== position) move(i);
        }}
      >
        <Numbers states={states} position={position} />
      </div>
    </aside>
  );
}
