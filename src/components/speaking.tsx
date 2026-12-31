import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { Hourglass, Microphone, SpeakerHigh, Stop, Timer, Trash, Waveform } from "@phosphor-icons/react";
import { time, type Question } from "@/lib/practice";
import { practiceFetch } from "@/lib/practice-fetch";
import { speakingAverage, speakingTraits } from "@/lib/speaking-focus";
import { hasSpeakingPrompt, isAutomaticSpeaking, speakingTiming } from "@/lib/speaking-limits";
import { recordingPauses } from "@/lib/speaking-pauses";
import { speakingResultSchema, type SpeakingResult } from "@/lib/speaking-report";
import { SpeakingTranscript } from "./speaking-transcript";
import { useSpeakingRecorder, type RecordingMode } from "./use-speaking-recorder";
import styles from "./speaking.module.css";

type SpeakingProps = { q: Question; accountId: string };
type RecorderProps = SpeakingProps & {
  children: React.ReactNode;
  prompt: React.RefObject<HTMLAudioElement | null>;
  autoStart?: RecordingMode;
  onModeChange: (mode: RecordingMode) => void;
  locked: boolean;
  practised: boolean;
  onPractise: (done: boolean) => void;
  onChecked: (result: SpeakingResult) => void;
  onBusy: (busy: boolean) => void;
};

function recordingUrl(q: Question, recordingId?: string) {
  const params = new URLSearchParams({ questionId: q.id });
  if (recordingId) params.set("recordingId", recordingId);
  return "/api/speaking?" + params;
}

const headers = (accountId: string) => ({
  "x-practice-account": accountId,
});

function playback(event: React.SyntheticEvent<HTMLAudioElement>) {
  document.querySelectorAll("audio").forEach((other) => {
    if (other !== event.currentTarget) other.pause();
  });
}

export function SpeakingRecorder({
  children,
  q,
  prompt,
  autoStart,
  onModeChange,
  accountId,
  locked,
  practised,
  onPractise,
  onChecked,
  onBusy,
}: RecorderProps) {
  const hasPrompt = hasSpeakingPrompt(q.kind);
  const automatic = isAutomaticSpeaking(q.kind);
  const timing = speakingTiming(q);
  const timerFirst = q.kind === "aloud" || q.kind === "situation";
  const mic = useSpeakingRecorder({
    locked,
    prompt: hasPrompt ? prompt : undefined,
    timing,
    onReady(audio) {
      onPractise(true);
      // The final recorder event owns this blob, including when the answer timer stops it.
      if (automatic) void check(audio);
    },
  });
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const complete = useRef(onChecked);
  const busy = mic.busy || checking;
  useLayoutEffect(() => {
    complete.current = onChecked;
  }, [onChecked]);
  useLayoutEffect(() => {
    onBusy(busy);
    return () => onBusy(false);
  }, [busy, onBusy]);
  useEffect(() => () => request.current?.abort(), []);

  const startAutomatically = useEffectEvent((mode: RecordingMode) => mic.start(mode));
  useEffect(() => {
    if (!autoStart || locked) return;
    // Cancel a superseded mount before requesting microphone permission.
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void startAutomatically(autoStart);
    });
    return () => {
      cancelled = true;
    };
  }, [autoStart, locked]);

  function start(mode: RecordingMode) {
    setError("");
    if (automatic) onModeChange(mode);
    void mic.start(mode);
  }

  async function check(audio: Blob) {
    if (request.current || locked) return;
    const controller = new AbortController();
    request.current = controller;
    setChecking(true);
    setError("");
    try {
      const pauses = await recordingPauses(audio);
      if (controller.signal.aborted) return;
      const response = await practiceFetch(recordingUrl(q), {
        method: "POST",
        headers: {
          ...headers(accountId),
          ...(pauses.length && { "x-speaking-pauses": JSON.stringify(pauses) }),
        },
        body: audio,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(70_000)]),
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setError(data.error || "We couldn’t check this recording. Please retry.");
        return;
      }
      complete.current(speakingResultSchema.parse(data));
    } catch {
      if (!controller.signal.aborted)
        setError("The check was interrupted. Your recording is still here. Try again.");
    } finally {
      request.current = null;
      setChecking(false);
    }
  }

  if (locked && !mic.url) return children;
  const listening = mic.phase === "listening";
  const preparing = mic.phase === "preparing";
  const answering = mic.phase === "answering" || mic.phase === "stopping";
  const recording = mic.phase === "answering" && !mic.timerOnly;
  const finished = mic.phase === "finished";
  const prepLeft = preparing ? mic.remaining : answering || finished ? 0 : timing.prep;
  const answerLeft = finished ? 0 : answering ? mic.remaining : timing.answer;
  const readyDot = <span className={styles.dot} data-ready-dot aria-hidden />;
  const status = {
    idle: q.audio && !mic.url ? "The prompt plays first." : "",
    requesting: "Waiting for microphone…",
    listening: timing.prep ? "Prep starts after the audio." : "Speak as soon as the audio ends.",
    preparing: mic.timerOnly ? "Prepare to speak." : "Recording starts when prep ends.",
    answering: mic.timerOnly ? "Speak now." : "Recording · Speak now",
    stopping: "Finishing recording…",
    finished: "Time’s up.",
  }[mic.phase];

  return (
    <>
      {!timerFirst && children}
      <div className="speech">
        {!locked && (
          <div className={styles.timing} data-sticky={timerFirst && mic.busy}>
            {q.kind === "repeat" && (
              <div className={styles.preparation} data-active={listening}>
                <span className={styles.phaseLabel}>
                  {listening ? readyDot : <SpeakerHigh aria-hidden />}
                  Listen
                </span>
              </div>
            )}
            {timing.prep > 0 && (
              <div className={styles.preparation} role="timer" aria-label="Prep time" data-active={preparing}>
                <span className={styles.phaseLabel}>
                  {preparing ? readyDot : <Hourglass aria-hidden />}
                  Prep time
                </span>
                <b>{time(prepLeft)}</b>
              </div>
            )}
            <div
              role="timer"
              aria-label="Answer time"
              data-active={answering}
              data-recording={recording}
              data-urgent={answering && answerLeft <= 5}
            >
              {recording ? (
                <span className={styles.phaseLabel}>
                  <span className={styles.dot} data-recording-dot aria-hidden />
                  Recording
                </span>
              ) : (
                <>
                  <Waveform aria-hidden />
                  Answer time
                </>
              )}
              <b>{time(answerLeft)}</b>
            </div>
          </div>
        )}
        {timerFirst && children}
        {!locked && !checking && (
          <div className={styles.controls}>
            {mic.busy ? (
              <>
                <button className="secondary" disabled={mic.phase === "stopping"} onClick={mic.stop}>
                  <Stop weight="fill" />
                  {!answering ? "Cancel" : mic.timerOnly ? "Stop timer" : "Stop recording"}
                </button>
                {preparing && (
                  <button className="text-btn" onClick={mic.skipPrep}>
                    Skip prep
                  </button>
                )}
                {automatic && recording && (
                  <button className="text-btn" onClick={mic.discard}>
                    Discard recording
                  </button>
                )}
              </>
            ) : (
              <>
                <button className="secondary" onClick={() => start("record")}>
                  <Microphone />
                  {mic.url ? "Record again" : "Record response"}
                </button>
                {mic.audio ? (
                  <button className="primary" onClick={() => mic.audio && check(mic.audio)}>
                    {automatic ? "Retry AI check" : "Check with AI"}
                  </button>
                ) : (
                  <button className="text-btn" onClick={() => start("timer")}>
                    <Timer aria-hidden /> Timer only
                  </button>
                )}
              </>
            )}
            <span role="status" className={mic.busy || finished ? styles.live : "muted"}>
              {status}
            </span>
          </div>
        )}
        {mic.url && !mic.busy && (
          <audio controls aria-label="Your recording" src={mic.url} onPlay={playback} />
        )}
        {(error || mic.error) && (
          <p className="bad-text" role="alert">
            {error || mic.error}
          </p>
        )}
        {!locked && !mic.busy && !mic.audio && (
          <label>
            <input type="checkbox" checked={practised} onChange={(e) => onPractise(e.target.checked)} />I
            practised aloud
          </label>
        )}
        <p className={checking ? styles.live : "muted"} role="status">
          {checking
            ? "Checking your recording and preparing feedback…"
            : locked
              ? "This preview disappears when you leave the question."
              : mic.timerOnly && (mic.busy || finished)
                ? "Timer only. Your microphone is off."
                : automatic
                  ? "When recording stops, OpenAI checks your answer. The app saves it privately and locks it after a successful check."
                  : "Audio stays on this question unless you choose Check with AI. Checking sends it to OpenAI, saves it privately and locks your answer."}
        </p>
      </div>
    </>
  );
}

function SavedRecording({ q, accountId, recordingId }: SpeakingProps & { recordingId: string }) {
  const [url, setUrl] = useState("");
  const [unavailable, setUnavailable] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      request.current?.abort();
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );

  async function manage(method: "GET" | "DELETE") {
    if (request.current) return;
    if (
      method === "DELETE" &&
      !window.confirm(
        "Permanently delete this recording? Your transcript and feedback will stay in your results.",
      )
    )
      return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError("");
    try {
      const response = await practiceFetch(recordingUrl(q, recordingId), {
        method,
        headers: headers(accountId),
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]),
      });
      if (response.status === 404 || (response.ok && method === "DELETE")) {
        setUrl("");
        setUnavailable(response.status === 404 ? "Recording unavailable." : "Recording deleted.");
      } else if (!response.ok) {
        setError((await response.json()).error || "Couldn’t access your recording.");
      } else {
        const audio = await response.blob();
        if (!controller.signal.aborted) setUrl(URL.createObjectURL(audio));
      }
    } catch {
      if (!controller.signal.aborted) setError("Couldn’t access your recording. Please retry.");
    } finally {
      request.current = null;
      setPending(false);
    }
  }

  if (unavailable)
    return (
      <p className="muted" role="status">
        {unavailable} Your feedback is still here.
      </p>
    );
  return (
    <div className={styles.controls}>
      {url ? (
        <audio controls aria-label="Saved recording" src={url} onPlay={playback} />
      ) : (
        <button className="secondary" disabled={pending} onClick={() => manage("GET")}>
          Load recording
        </button>
      )}
      <button className="text-btn" disabled={pending} onClick={() => manage("DELETE")}>
        <Trash /> Delete recording
      </button>
      {pending && (
        <span className="muted" role="status">
          Working…
        </span>
      )}
      {error && (
        <p className="bad-text" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function SpeakingReport({ q, accountId, result }: SpeakingProps & { result: SpeakingResult }) {
  const { report, recordingId } = result;
  const traits = speakingTraits(q).map(({ key, label }) => ({ name: label, ...report[key] }));
  return (
    <section className={styles.report} data-speaking-report aria-label="AI speaking feedback">
      <div>
        <div className={styles.transcriptHeader}>
          <h3>AI speaking feedback</h3>
          <strong>Average {speakingAverage(q, report).toFixed(1)}/5</strong>
        </div>
        <p className="muted">Practice scores out of 5. These don’t predict your PTE score.</p>
      </div>
      <SpeakingTranscript q={q} report={report} />
      <SavedRecording key={recordingId} q={q} accountId={accountId} recordingId={recordingId} />
      <dl className={styles.traits}>
        {traits.map(({ name, score, feedback }) => (
          <div key={name}>
            <dt>
              {name} <span>{score}/5</span>
            </dt>
            <dd>{feedback}</dd>
          </div>
        ))}
      </dl>
      <div className={styles.next}>
        <strong>Try next</strong>
        <p>{report.nextStep}</p>
      </div>
    </section>
  );
}
