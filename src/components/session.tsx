import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Clock, X } from "@phosphor-icons/react";
import {
  graded,
  index,
  scoreOnLeave,
  sessionProgress,
  skillNames,
  time,
  types,
  type Session,
} from "@/lib/practice";
import { assessDraftItem } from "@/lib/attempts";
import { practiceFetch } from "@/lib/practice-fetch";
import type { EmailResult } from "@/lib/email-score";
import { isSummary, summaryResultSchema, type SummaryResult } from "@/lib/summary-score";
import type { SpeakingResult } from "@/lib/speaking-report";
import { isAutomaticSpeaking } from "@/lib/speaking-limits";
import { writingSecondsLeft, startWritingTimer, writingDeadline, writingLimit } from "@/lib/writing-timer";
import type { Attempt } from "@/lib/storage";
import { Brand, Modal, Save, speakingStart, type BookmarkProps } from "./common";
import { Exercise, Feedback } from "./exercise";
import { EmailReport, SummaryReport } from "./email-report";
import { SpeakingRecorder, SpeakingReport } from "./speaking";
import type { RecordingMode } from "./use-speaking-recorder";
import { TestProgress } from "./test-progress";

type TestProps = BookmarkProps & {
  accountId: string;
  draft: Session;
  startSpeaking: boolean;
  update: (s: Session) => void;
  finish: (a: Attempt) => void;
};

function useWritingCountdown(limit: number, deadline?: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (deadline === undefined) return;
    let timer: number;
    const tick = () => {
      window.clearTimeout(timer);
      const current = Date.now();
      setNow(current);
      // Align the next update with the deadline, even if the tab was suspended.
      const remaining = deadline - current;
      if (remaining > 0) timer = window.setTimeout(tick, remaining % 1000 || 1000);
    };
    tick();
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [deadline]);
  return deadline === undefined ? undefined : writingSecondsLeft(deadline, now, limit);
}

export function Test({ draft, startSpeaking, update, finish, accountId, ...save }: TestProps) {
  const { position, ids, responses, checked, editing } = draft;
  const q = index.get(ids[position])!;
  const [seconds, setSeconds] = useState(draft.seconds);
  // Practice and Next start an attempt once. Back, jumps and restored drafts stay idle.
  const [autoStart, setAutoStart] = useState<{ id: string; playAt?: number } | undefined>(
    startSpeaking ? { id: q.id } : undefined,
  );
  const shouldStart = autoStart?.id === q.id;
  const automatic = isAutomaticSpeaking(q.kind);
  const [recordingMode, setRecordingMode] = useState<RecordingMode>("record");
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const sent = useRef(false);
  const total = ids.length;
  const answers = responses[q.id] || [];
  const locked = checked.includes(q.id);
  const result = draft.emailResults?.[q.id];
  const summary = draft.summaryResults?.[q.id];
  const writingTask = isSummary(q) || q.kind === "email";
  const speakingResult = draft.speakingResults?.[q.id];
  const deadline = writingDeadline(draft);
  const timeLeft = useWritingCountdown(writingLimit(q), deadline);
  const expired = timeLeft === 0;
  const last = position === total - 1;
  const nextKind = last ? undefined : index.get(ids[position + 1])?.kind;
  const showStartHint = isAutomaticSpeaking(nextKind) && !checked.includes(ids[position + 1]) && !checking;
  const progress = useMemo(
    () => sessionProgress({ ids, responses, checked, editing }),
    [ids, responses, checked, editing],
  );
  const blanks = progress.incomplete;
  const question = useRef<HTMLElement>(null);
  const speakingPrompt = useRef<HTMLAudioElement>(null);
  const handleSpeakingBusy = useCallback((busy: boolean) => {
    // Consume the start signal when the attempt begins, even if the student cancels.
    if (busy) setAutoStart(undefined);
    setChecking(busy);
  }, []);
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (!document.hidden) setSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);
  useEffect(() => {
    const timed = startWritingTimer(draft, Date.now());
    if (timed !== draft || seconds > draft.seconds + 4) update({ ...timed, seconds });
  }, [seconds, update, draft]);

  function move(position: number, viaNext = false) {
    if (checking) return;
    setAutoStart(viaNext ? { id: ids[position], playAt: Date.now() + 2000 } : undefined);
    setCheckError("");
    update({ ...draft, position, seconds, editing: undefined });
    setConfirmFinish(false);
    window.scrollTo(0, 0);
  }
  function askToFinish() {
    setAutoStart(undefined);
    setConfirmFinish(true);
  }
  function next() {
    if (!last) return move(position + 1, true);
    if (blanks.length) askToFinish();
    else submit();
  }
  function submit() {
    if (sent.current) return;
    sent.current = true;
    finish({
      title: draft.title,
      id: draft.id,
      skill: draft.skill,
      completedAt: new Date().toISOString(),
      seconds,
      items: ids.map((id) => assessDraftItem(draft, id)),
    });
  }
  function change(value: string[]) {
    if (deadline !== undefined && Date.now() >= deadline) return;
    update({
      ...draft,
      seconds,
      editing: scoreOnLeave(q) ? q.id : undefined,
      responses: { ...responses, [q.id]: value },
    });
  }
  async function check() {
    if (!writingTask) return lockAnswer();
    if (request.current || !answers[0]?.trim()) return;
    const controller = new AbortController();
    request.current = controller;
    setChecking(true);
    setCheckError("");
    try {
      const response = await practiceFetch(isSummary(q) ? "/api/summary-check" : "/api/email-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questionId: q.id, answer: answers[0] }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(40_000)]),
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setCheckError(data.error || "AI feedback is unavailable. Please try again.");
        return;
      }
      if (isSummary(q)) {
        const parsed = summaryResultSchema.safeParse(data);
        if (!parsed.success || parsed.data.kind !== q.kind) {
          setCheckError("The summary feedback was incomplete. Please retry.");
          return;
        }
        lockAnswer({ summaryResult: parsed.data });
      } else lockAnswer({ emailResult: data });
    } catch {
      if (!controller.signal.aborted)
        setCheckError("The check was interrupted. Your answer is saved. Try again.");
    } finally {
      request.current = null;
      setChecking(false);
    }
  }
  function lockAnswer({
    emailResult,
    summaryResult,
    speech,
  }: {
    emailResult?: EmailResult;
    summaryResult?: SummaryResult;
    speech?: SpeakingResult;
  } = {}) {
    update({
      ...draft,
      seconds,
      editing: undefined,
      checked: [...checked, q.id],
      ...(emailResult && {
        emailResults: { ...draft.emailResults, [q.id]: emailResult },
      }),
      ...(summaryResult && {
        summaryResults: { ...draft.summaryResults, [q.id]: summaryResult },
      }),
      ...(speech && {
        speakingResults: { ...draft.speakingResults, [q.id]: speech },
      }),
      responses: speech
        ? { ...responses, [q.id]: ["Practised aloud"] }
        : q.skill === "speaking" && !answers.length
          ? { ...responses, [q.id]: ["Reviewed sample"] }
          : responses,
    });
    requestAnimationFrame(() => {
      const firstMiss = question.current?.querySelector('.blank-result:not([data-state="correct"])');
      const target =
        firstMiss ??
        question.current?.querySelector(
          "[data-email-report], [data-summary-report], [data-speaking-report], .feedback",
        );
      target?.scrollIntoView({
        block: emailResult || summaryResult || speech ? "start" : "nearest",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      });
    });
  }
  const exercise = (
    <Exercise
      q={q}
      audioRef={q.skill === "speaking" ? speakingPrompt : undefined}
      autoPlayAt={shouldStart && q.skill === "listening" ? autoStart.playAt : undefined}
      disablePlayback={checking && q.skill === "speaking"}
      locked={locked || expired || checking}
      value={answers}
      change={change}
    />
  );
  return (
    <>
      <header className="top">
        <div className="wrap test-header">
          <Brand />
          <span className="test-name">{draft.title}</span>
          <div className="flex">
            <span className="elapsed" title="Total time spent on this test">
              <Clock />
              {time(seconds)}
            </span>
            <a
              className="quit"
              href={checking ? undefined : "#practice"}
              aria-disabled={checking}
              aria-label="Save and exit"
            >
              <X />
              <span>Save & exit</span>
            </a>
          </div>
        </div>
      </header>
      <main className="wrap test-main">
        <TestProgress
          progress={progress}
          position={position}
          move={move}
          timeLeft={timeLeft}
          timerLabel={q.kind === "email" ? "Email" : "Summary"}
          checking={checking}
          showAnswered={
            draft.skill === "speaking" ||
            draft.skill === "writing" ||
            (q.kind === "spokenSummary" && ids.every((id) => index.get(id)?.kind === "spokenSummary"))
          }
        />
        <div className="test-content">
          <article className="paper" key={q.id} ref={question}>
            <div className="section-head">
              <div className="question-jump">
                <span className="overline">{skillNames[q.skill]}</span>
                Question {position + 1} of {total}
              </div>
              <Save q={q} {...save} />
            </div>
            <h2>{types[q.kind]}</h2>
            {q.kind === "summary" && q.number !== undefined && (
              <p className="pdf-reference">
                {q.title} · {q.source}
              </p>
            )}
            {q.section && (
              <p className="pdf-reference">
                {q.title} · {q.category ?? "Section " + q.section} · Question {q.number}
              </p>
            )}
            {q.skill === "speaking" && !speakingResult ? (
              <SpeakingRecorder
                q={q}
                prompt={speakingPrompt}
                accountId={accountId}
                locked={locked}
                autoStart={automatic && !locked && shouldStart ? recordingMode : undefined}
                onModeChange={setRecordingMode}
                practised={!!answers[0]}
                onPractise={(done) => change(done ? ["Practised aloud"] : [])}
                onBusy={handleSpeakingBusy}
                onChecked={(speech) => lockAnswer({ speech })}
              >
                {exercise}
              </SpeakingRecorder>
            ) : (
              <>
                {exercise}
                {speakingResult && (
                  <>
                    <SpeakingReport q={q} accountId={accountId} result={speakingResult} />
                    <a className="action-text" href="#history/speaking">
                      View speaking scores in History
                    </a>
                  </>
                )}
              </>
            )}
            {expired && !checking && (
              <p role="status" className="writing-expired">
                Time’s up.{" "}
                {answers[0]?.trim()
                  ? "Your answer is locked. You can still check it with AI."
                  : "No answer was entered. Retake the test to try again."}
              </p>
            )}
            {editing === q.id && progress.states[position] === "partial" && (
              <p className="score-hint">
                {blanks.includes(position)
                  ? "Fill in the remaining blanks to complete this question."
                  : "Check your answer or move on to score it."}
              </p>
            )}
            {writingTask && !locked && (
              <p className="score-hint" role="status">
                {checking
                  ? "Checking your answer against the PTE Core criteria…"
                  : "Checking locks your answer. AI feedback sends your response and the task to OpenAI."}
              </p>
            )}
            {checkError && (
              <div className="writing-error" role="alert">
                {checkError}{" "}
                <button
                  className="text-btn"
                  onClick={() => {
                    setCheckError("");
                    lockAnswer();
                  }}
                >
                  Show sample instead
                </button>
              </div>
            )}
            {result && <EmailReport result={result} q={q} />}
            {summary && <SummaryReport result={summary} q={q} />}
            {locked &&
              (result || summary ? (
                <>
                  <details className="writing-sample">
                    <summary>Compare with the sample {summary ? "summary" : "email"}</summary>
                    <p className="answer">{q.answers[0]}</p>
                    {summary && q.explanation && <p className="score-hint">{q.explanation}</p>}
                  </details>
                  {summary && q.audio && (
                    <details className="writing-sample">
                      <summary>Audio transcript</summary>
                      <p>{q.audio}</p>
                    </details>
                  )}
                </>
              ) : (
                <Feedback q={q} value={answers} />
              ))}
            {showStartHint && (
              <p id="next-speaking" className="score-hint">
                Next {speakingStart[nextKind]}.{" "}
                {recordingMode === "timer"
                  ? "Timer only keeps your microphone off."
                  : "Recording and the AI check follow automatically."}
              </p>
            )}
            <div className="test-actions">
              <button
                className="secondary"
                disabled={!position || checking}
                onClick={() => move(position - 1)}
              >
                <ArrowLeft />
                Back
              </button>
              {!locked && (
                <button
                  className={writingTask ? "check writing-check" : "check"}
                  onClick={check}
                  disabled={checking || ((writingTask || graded(q)) && !answers.some((a) => a.trim()))}
                >
                  {writingTask
                    ? checking
                      ? "Checking…"
                      : "Check with AI"
                    : q.suggested
                      ? "Show suggestions"
                      : graded(q)
                        ? "Check answer"
                        : "Show sample"}
                </button>
              )}
              <button
                className="primary"
                disabled={checking}
                onClick={next}
                aria-describedby={showStartHint ? "next-speaking" : undefined}
              >
                {last ? "Finish test" : "Next"}
                {last ? <Check /> : <ArrowRight />}
              </button>
            </div>
          </article>
          {!last && (
            <button className="text-btn" disabled={checking} onClick={askToFinish}>
              Finish early
            </button>
          )}
        </div>
      </main>
      {confirmFinish && (
        <Modal title="Finish this test?" close={() => setConfirmFinish(false)}>
          <p>
            {blanks.length
              ? blanks.length +
                " of " +
                total +
                " incomplete. " +
                (blanks.some((i) => graded(index.get(ids[i])!))
                  ? "Unanswered graded questions count as incorrect."
                  : "You can still review the samples.")
              : "Your answers are ready for review."}
          </p>
          {blanks.length > 0 && (
            <a className="text-btn resume-later" href="#practice">
              Save &amp; exit to continue later
            </a>
          )}
          <div className="modal-actions">
            <button
              className="secondary"
              onClick={() => (blanks.length ? move(blanks[0]) : setConfirmFinish(false))}
            >
              {blanks.length ? "First incomplete" : "Go back"}
            </button>
            <button className="primary" onClick={submit}>
              Submit test
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
