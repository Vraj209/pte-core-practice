import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowCounterClockwise,
  ArrowRight,
  Check,
  CheckCircle,
  Pause,
  Play,
  X,
  XCircle,
} from "@phosphor-icons/react";
import aloudAudio from "@/data/aloud-audio.json";
import {
  dictationDiff,
  emailLength,
  grade,
  matchesAnswer,
  paragraphLetter,
  time,
  wordCount,
  type Question,
} from "@/lib/practice";
import { Dropdown } from "./dropdown";
import { writingMinutes } from "@/lib/writing-timer";

const Paragraphs = dynamic(() => import("./paragraphs"));
const ReadingBlanks = dynamic(() => import("./reading-blanks"));
const speeds = [0.75, 1, 1.25, 1.5].map((value) => ({ value, label: value + "×" }));

type PlaybackProps = {
  audioRef?: React.RefObject<HTMLAudioElement | null>;
  autoPlayAt?: number;
  disablePlayback?: boolean;
};

export function Player({ q, disablePlayback, autoPlayAt, audioRef }: PlaybackProps & { q: Question }) {
  const localAudio = useRef<HTMLAudioElement>(null);
  const audio = audioRef ?? localAudio;
  const playTimer = useRef<number | undefined>(undefined);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [current, setCurrent] = useState(0);
  const [error, setError] = useState(false);
  const play = useCallback(() => {
    window.clearTimeout(playTimer.current);
    setError(false);
    const element = audio.current;
    if (!element) return;
    if (element.error) element.load();
    element.play().catch((error) => {
      // Pausing while the browser is buffering cancels the pending play request.
      if (error.name !== "AbortError") setError(true);
    });
  }, [audio]);
  useEffect(() => {
    if (autoPlayAt === undefined) return;
    const timer = window.setTimeout(play, Math.max(0, autoPlayAt - Date.now()));
    playTimer.current = timer;
    return () => window.clearTimeout(timer);
  }, [autoPlayAt, play]);
  return (
    <>
      <div className="player" inert={disablePlayback}>
        <audio
          ref={audio}
          preload={autoPlayAt === undefined ? "metadata" : "auto"}
          src={"/audio/" + q.id + ".mp3"}
          onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
          onPlay={(e) => {
            setError(false);
            document.querySelectorAll<HTMLAudioElement>("audio").forEach((other) => {
              if (other !== e.currentTarget && !other.paused) other.pause();
            });
            setPlaying(true);
          }}
          onPause={() => setPlaying(false)}
          onError={() => setError(true)}
        />
        <button
          className="play"
          aria-label={playing ? "Pause audio" : "Play audio"}
          onClick={() => (playing ? audio.current?.pause() : play())}
        >
          {playing ? <Pause weight="fill" /> : <Play weight="fill" />}
        </button>
        <span>{time(Math.floor(current))}</span>
        <input
          aria-label="Audio position"
          type="range"
          min={0}
          max={duration}
          value={current}
          step={0.05}
          onChange={(e) => {
            if (audio.current) audio.current.currentTime = Number(e.target.value);
          }}
        />
        <span>{time(Math.round(duration))}</span>
        <button
          className="icon-btn"
          title="Replay"
          aria-label="Replay audio"
          onClick={() => {
            if (audio.current) audio.current.currentTime = 0;
            play();
          }}
        >
          <ArrowCounterClockwise size={19} />
        </button>
        <Dropdown
          label="Playback speed"
          variant="compact"
          options={speeds}
          defaultValue={1}
          onChange={(speed) => {
            if (audio.current) audio.current.playbackRate = speed;
          }}
        />
      </div>
      {error && (
        <p role="alert" className="bad-text">
          {audioRef
            ? "The prompt couldn’t play. Check your connection and try again."
            : "Audio couldn’t play. Check your connection and press play to retry."}
        </p>
      )}
    </>
  );
}

export type InputProps = { q: Question; value: string[]; change: (value: string[]) => void; locked: boolean };

const instructions = {
  dictation: "Listen and type the sentence you hear. Capitalization and punctuation don’t count.",
  spokenSummary: `Summarize the recording in 20–30 words. You have ${writingMinutes.spokenSummary} minutes, including listening time.`,
  dropdown: "Choose the best answer from each dropdown to complete the passage.",
  blanks: "Drag a word into each blank, or select a word and then a blank. Use each word only once.",
  highlight: "Select each word in the passage that differs from the recording.",
  single: "Choose one answer.",
  multiple: "Choose all correct answers.",
  missing: "Listen for the best ending. The recording stops just before the missing word or phrase.",
  repeat: "As soon as the audio ends, repeat the sentence exactly as you heard it.",
  short: "As soon as the audio ends, answer aloud with a word or a short phrase.",
  situation: "Listen and read along. After the audio, prepare your response and speak in a suitable tone.",
  describe: "Describe the main features of the image aloud.",
  aloud: "Read the passage aloud at a natural pace. Focus on pronunciation and phrasing.",
  email: "Write an email addressing each point in the prompt.",
  summary: `Summarize the main ideas of the passage in 25–50 words. You have ${writingMinutes.summary} minutes.`,
};

export function CheckedBlanks({ q, value }: Pick<InputProps, "q" | "value">) {
  return q.passage?.split("___").map((text, i) => {
    const expected = q.answers[i];
    if (expected === undefined) return text;
    const given = value[i]?.trim();
    const state = !given ? "empty" : matchesAnswer(q.kind, expected, value[i]) ? "correct" : "incorrect";
    const label = `Blank ${i + 1}, ${state}`;
    return (
      <span key={i}>
        {text}
        <span className="blank-result" data-state={state} role="group" aria-label={label}>
          {state === "correct" ? (
            <ins>
              <Check weight="bold" aria-hidden />
              {given}
            </ins>
          ) : (
            <>
              {given ? (
                <del>
                  <X weight="bold" aria-hidden />
                  {given}
                </del>
              ) : (
                <span className="blank-empty">Blank {i + 1}</span>
              )}
              <span className="blank-correction">
                <ArrowRight weight="bold" aria-hidden />
                <span className="blank-key-label">Correct answer </span>
                <ins>{expected}</ins>
              </span>
            </>
          )}
        </span>
      </span>
    );
  });
}

function BlankPassage({ q, value, change, locked }: InputProps) {
  if (locked && !q.suggested) return <CheckedBlanks q={q} value={value} />;
  if (q.skill === "reading" && q.kind === "blanks" && !q.suggested && q.options) {
    return <ReadingBlanks q={q} words={q.options} value={value} change={change} />;
  }
  function update(i: number, word: string) {
    change(q.answers.map((_, j) => (j === i ? word : value[j] || "")));
  }
  return q.passage?.split("___").map((text, i) => {
    const choices = q.suggested ? undefined : q.choices?.[i];
    const label = "Blank " + (i + 1);
    const placeholder = "(" + (i + 1) + ")";
    return (
      <span key={i}>
        {text}
        {i < q.answers.length &&
          (choices ? (
            <Dropdown
              label={label}
              variant="blank"
              placeholder={placeholder}
              disabled={locked}
              value={value[i] || null}
              options={choices.map((word) => ({ value: word, label: word }))}
              onChange={(word) => update(i, word)}
              onClear={() => update(i, "")}
            />
          ) : (
            <input
              aria-label={label}
              disabled={locked}
              value={value[i] || ""}
              onChange={(e) => update(i, e.target.value)}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              maxLength={100}
              placeholder={placeholder}
            />
          ))}
      </span>
    );
  });
}

export function Exercise(props: InputProps & PlaybackProps) {
  const { q, value, change, locked } = props;
  if (q.kind === "order") return <Paragraphs key={q.id} {...props} />;
  const toggle = (s: string) => change(value.includes(s) ? value.filter((v) => v !== s) : [...value, s]);
  const instruction = q.suggested
    ? "Type the missing words. This excerpt has suggested answers for self-review and won’t affect your score."
    : q.kind === "blanks" && q.audio
      ? "Listen and type the missing words into the passage."
      : instructions[q.kind];
  return (
    <div className="exercise">
      <p className="instruction">
        {instruction}
        {q.kind === "email" && " " + (emailLength(q) || "Aim for 80–120 words.")}
      </p>
      {q.suggested && !!q.options?.length && (
        <p className="muted">Partial word bank · {q.options.join(", ")}</p>
      )}
      {q.audio && (
        <Player
          q={q}
          audioRef={props.audioRef}
          disablePlayback={props.disablePlayback}
          autoPlayAt={props.autoPlayAt}
        />
      )}
      {q.image && (
        <a href={q.image} target="_blank" rel="noreferrer" title="Open full-size image">
          <img className="question-image" src={q.image} alt={q.title} />
        </a>
      )}
      {q.passage && (
        <div
          className={
            "passage " + (q.kind === "dropdown" ? "blanks" : q.kind === "summary" ? "written" : q.kind)
          }
        >
          {q.kind === "blanks" || q.kind === "dropdown" ? (
            <BlankPassage {...props} />
          ) : q.kind === "highlight" ? (
            q.passage.split(/\s+/).map((word, i) => (
              <span key={i}>
                <button
                  disabled={locked}
                  aria-pressed={value.includes(String(i))}
                  onClick={() => toggle(String(i))}
                >
                  {word}
                </button>{" "}
              </span>
            ))
          ) : (
            q.passage
          )}
        </div>
      )}
      {q.prompt && <p className="prompt">{q.prompt}</p>}
      {q.points && (
        <ul className="email-points">
          {q.points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      )}
      {(q.kind === "dictation" || q.kind === "spokenSummary" || q.skill === "writing") && (
        <div>
          <textarea
            disabled={locked}
            aria-label="Your answer"
            placeholder={q.kind === "dictation" ? "Type the sentence here…" : "Write your response here…"}
            rows={q.kind === "dictation" ? 3 : 8}
            autoCorrect="off"
            spellCheck={false}
            autoComplete="off"
            maxLength={q.audio ? 1000 : 5000}
            value={value[0] || ""}
            onChange={(e) => change([e.target.value])}
          />
          <div className="word-count">{wordCount(value[0] || "")} words</div>
        </div>
      )}
      {q.options && q.kind !== "blanks" && (
        <div className={"options " + q.kind}>
          {q.options.map((s, i) => (
            <button
              key={s}
              disabled={locked}
              aria-pressed={value.includes(s)}
              onClick={() => (q.kind === "multiple" ? toggle(s) : change([s]))}
            >
              <span>{value.includes(s) ? <Check weight="bold" /> : String.fromCharCode(65 + i)}</span>
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Feedback({ q, value, verdict }: { q: Question; value: string[]; verdict?: boolean | null }) {
  const result = verdict === undefined ? grade(q, value) : verdict;
  const words = q.passage?.split(/\s+/) || [];
  const display = (values: string[]) =>
    q.kind === "highlight" ? values.map((i) => words[Number(i)]).join(", ") : values.join("\n");
  const compareSelections = !result && value.length > 0 && (q.kind === "multiple" || q.kind === "highlight");
  const missed = q.answers.filter((a) => !value.includes(a));
  const extra = value.filter((a) => !q.answers.includes(a));
  return (
    <div className="feedback">
      {result !== null && (
        <strong className={result ? "good-text" : "bad-text"}>
          {result ? (
            <>
              <CheckCircle weight="fill" />
              Correct
            </>
          ) : (
            <>
              <XCircle weight="fill" />
              Incorrect
            </>
          )}
        </strong>
      )}
      {q.section === "03" && (
        <div>
          <small>Correct order</small>
          <p>{q.answers.map((s) => paragraphLetter(q, s)).join(" → ")}</p>
        </div>
      )}
      {q.suggested ? (
        <div>
          <small>Suggested answers · Self-review</small>
          <ol className="corrections">
            {q.answers.map((answer, i) => (
              <li key={i}>
                {answer} · You wrote {value[i]?.trim() || "—"}
              </li>
            ))}
          </ol>
        </div>
      ) : q.kind === "blanks" || q.kind === "dropdown" || q.kind === "order" ? (
        <ol className="corrections">
          {q.answers.map((answer, i) => {
            const ok = matchesAnswer(q.kind, answer, value[i]);
            return (
              <li key={i}>
                {!ok && (
                  <>
                    <del>{value[i] || "Blank"}</del>
                    {" → "}
                  </>
                )}
                <ins>{answer}</ins>
              </li>
            );
          })}
        </ol>
      ) : (
        <>
          {q.skill !== "speaking" && !result && (
            <div>
              <small>Your answer</small>
              <p>{display(value).trim() || "No answer"}</p>
            </div>
          )}
          {compareSelections && (
            <div className="selection-diff">
              {!!extra.length && (
                <p>
                  Selected by mistake <del>{display(extra)}</del>
                </p>
              )}
              {!!missed.length && (
                <p>
                  Missed <ins>{display(missed)}</ins>
                </p>
              )}
            </div>
          )}
          {q.kind === "dictation" && !result && !!value[0] && (
            <div>
              <small>Word corrections</small>
              <p>
                {dictationDiff(q.answers[0], value[0]).map((word, i) => (
                  <span key={i}>
                    {word.state === "extra" ? (
                      <del>{word.word}</del>
                    ) : word.state === "missing" ? (
                      <ins>{word.word}</ins>
                    ) : (
                      word.word
                    )}{" "}
                  </span>
                ))}
              </p>
            </div>
          )}
          <div>
            <small>
              {result === null
                ? "Sample response"
                : q.kind === "highlight"
                  ? "Words to highlight"
                  : q.answers.length > 1
                    ? "Correct answers"
                    : "Correct answer"}
            </small>
            {q.kind === "aloud" && Object.hasOwn(aloudAudio, q.id) && (
              <div role="group" aria-label={`Sample reading for ${q.title}`}>
                <Player q={q} />
              </div>
            )}
            <p className="answer">{display(q.answers)}</p>
          </div>
        </>
      )}
      {q.explanation && (
        <div>
          <small>{q.section ? "Source note" : "Why it works"}</small>
          <p>{q.explanation}</p>
        </div>
      )}
      {q.audio && q.audio !== q.prompt && q.kind !== "dictation" && q.kind !== "repeat" && (
        <details>
          <summary>Audio transcript</summary>
          <p>
            {q.audio}
            {q.kind === "missing" ? " …" : ""}
          </p>
        </details>
      )}
      <span className="source">{q.source}</span>
    </div>
  );
}
