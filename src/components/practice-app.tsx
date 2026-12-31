"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Header, Home, SkillPage } from "@/components/dashboard";
import type { Start } from "@/components/common";
import { History, Review, Saved } from "@/components/review";
import { Test } from "@/components/session";
import {
  completed,
  index,
  loadQuestions,
  newId,
  skills,
  type QuestionBank,
  type Session,
  type Skill,
} from "@/lib/practice";
import { notifyAccountChange, useAccountSync } from "@/lib/auth-client";
import { buildInsights } from "@/lib/insights";
import { assessDraftItem } from "@/lib/attempts";
import { isAutomaticSpeaking } from "@/lib/speaking-limits";
import { AccountDialog } from "./account";
import { practiceProgress, StartDialog, type PendingStart } from "./practice-start";
import { createPracticeStore, type Attempt, type Progress, type StorageMode } from "@/lib/storage";

const status = {
  local: "Progress is saved in this browser.",
  offline: "Neon sync pending. Keep this browser’s data until the next sync.",
  cloud: null,
};
const getRoute = () => location.hash.slice(1) || "practice";

type User = { id: string; name: string; email: string };
export function PracticeApp({ user, questions }: { user: User; questions: QuestionBank }) {
  useAccountSync();
  const storage = useMemo(() => createPracticeStore(user.id), [user.id]);
  const [offerImport, setOfferImport] = useState(false);
  const [importing, setImporting] = useState(false);
  const [profile, setProfile] = useState(false);
  const [now, setNow] = useState<Date | null>(null);
  const [progress, setProgress] = useState<Progress>({
    attempts: [],
    bookmarks: [],
    mode: "local",
  });
  const [route, setRoute] = useState("practice");
  const [draft, setDraft] = useState<Session | null>(null);
  const [speakingLaunch, setSpeakingLaunch] = useState<string>();
  const [pending, setPending] = useState<PendingStart | null>(null);
  const [ready, setReady] = useState(false);
  const [writes, setWrites] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  const visibleDraft = route === "session" ? null : draft;
  const speakingHistory = route === "history/speaking";
  const insights = useMemo(
    () => buildInsights(progress.attempts, visibleDraft),
    [progress.attempts, visibleDraft],
  );

  const refreshProgress = useCallback(async () => {
    const latest = await storage.loadProgress();
    setProgress(latest);
    setDraft(storage.currentDraft());
    setReady(true);
  }, [storage]);

  useEffect(() => {
    if (!ready || !speakingHistory) return;
    const heading = document.getElementById("speaking-scores");
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: "start" });
  }, [ready, speakingHistory]);

  useEffect(() => {
    if (progress.mode !== "offline") return;
    const retry = window.setInterval(() => {
      if (navigator.onLine && !document.hidden) void refreshProgress();
    }, 30000);
    return () => window.clearInterval(retry);
  }, [progress.mode, refreshProgress]);

  useEffect(() => {
    loadQuestions(questions);
    setNow(new Date());
    const navigate = () => {
      const nextRoute = getRoute();
      setRoute(nextRoute);
      if (nextRoute !== "session") setSpeakingLaunch(undefined);
      setPending(null);
      setProfile(false);
      window.scrollTo(0, 0);
    };
    navigate();
    window.addEventListener("hashchange", navigate);
    try {
      if (!localStorage.getItem("pte-core.imported." + user.id)) {
        const guest = createPracticeStore();
        const previous = guest.cachedProgress();
        setOfferImport(
          Boolean(previous.attempts.length || previous.bookmarks.length || guest.currentDraft()),
        );
      }
    } catch {
      /* No readable draft. */
    }
    setDraft(storage.currentDraft());
    setProgress({ ...storage.cachedProgress(), mode: "local" });
    void refreshProgress();
    const focus = () => {
      if (getRoute() !== "session") void refreshProgress();
    };
    window.addEventListener("online", refreshProgress);
    window.addEventListener("focus", focus);
    return () => {
      window.clearTimeout(timer.current);
      window.removeEventListener("online", refreshProgress);
      window.removeEventListener("focus", focus);
      window.removeEventListener("hashchange", navigate);
    };
  }, [questions, refreshProgress, storage, user.id]);

  function update(d: Session) {
    const timerOnly =
      draft &&
      draft.responses === d.responses &&
      draft.position === d.position &&
      draft.checked === d.checked &&
      draft.emailDeadlines === d.emailDeadlines &&
      draft.emailResults === d.emailResults &&
      draft.summaryDeadlines === d.summaryDeadlines &&
      draft.summaryResults === d.summaryResults &&
      draft.speakingResults === d.speakingResults &&
      draft.seconds !== d.seconds;
    setDraft(d);
    if (!timerOnly) {
      storage.editDraft(d);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void trackSave(storage.flushDraft()), 500);
    }
  }
  // Push the last change immediately when leaving the test screen.
  useEffect(() => {
    if (route === "session" || getRoute() === "session" || !draft || !ready) return;
    if (draft.editing) {
      const saved = { ...draft, editing: undefined };
      storage.editDraft(saved);
      setDraft(saved);
    }
    if (timer.current !== undefined) {
      window.clearTimeout(timer.current);
      timer.current = undefined;
      void trackSave(storage.flushDraft());
    }
  }, [route, ready, draft, storage]);
  function begin(d: Session) {
    // Only Practice on the Speaking page can arm the microphone on entry.
    const automatic = route === "speaking" && isAutomaticSpeaking(index.get(d.ids[d.position])?.kind);
    setSpeakingLaunch(automatic ? d.id : undefined);
    update(d);
    setPending(null);
    location.hash = "session";
  }
  const start: Start = (questions, title, mode = "practice") => {
    if (!questions.length) return;
    const fresh: Session = {
      title,
      id: newId(),
      position: 0,
      responses: {},
      checked: [],
      seconds: 0,
      skill: questions.every((q) => q.skill === questions[0].skill) ? questions[0].skill : "mixed",
      ids: questions.map((q) => q.id),
    };
    if (mode === "practice" && skills.includes(route.split("/")[0] as Skill)) {
      const progress = practiceProgress(fresh, draft, insights.completedIds);
      if (progress.answered) return setPending({ fresh, progress });
      if (progress.resume) return begin(progress.resume);
    }
    if (draft) setPending({ fresh });
    else begin(fresh);
  };
  async function trackSave(promise: Promise<StorageMode>) {
    setWrites((n) => n + 1);
    try {
      const mode = await promise;
      setProgress({ ...storage.cachedProgress(), mode });
    } finally {
      setWrites((n) => n - 1);
    }
  }
  const storageMessage = writes ? "Saving changes…" : !ready ? "Checking progress…" : status[progress.mode];
  const save = {
    bookmarks: progress.bookmarks,
    toggleBookmark: (q: { id: string }) => {
      const saved = !progress.bookmarks.includes(q.id);
      setProgress((p) => ({
        ...p,
        bookmarks: saved ? [q.id, ...p.bookmarks] : p.bookmarks.filter((id) => id !== q.id),
      }));
      void trackSave(storage.setBookmark(q.id, saved));
    },
  };
  function finish(attempt: Attempt) {
    setProgress((p) => ({ ...p, attempts: [attempt, ...p.attempts] }));
    window.clearTimeout(timer.current);
    timer.current = undefined;
    void trackSave(storage.saveAttempt(attempt));
    setDraft(null);
    location.replace("#review/" + attempt.id);
  }
  function confirmStart(next: Session) {
    // A sync while the dialog was open may have brought in newer answers.
    if (next.id === draft?.id) return begin({ ...draft, position: next.position });
    const items = draft?.ids
      .filter((id) => completed(index.get(id)!, draft.responses[id]))
      .map((id) => assessDraftItem(draft, id));
    if (draft && items?.length) {
      void trackSave(
        storage.saveAttempt({
          id: draft.id,
          title: items.length === draft.ids.length ? draft.title : draft.title + " · Partial",
          skill: draft.skill,
          seconds: draft.seconds,
          completedAt: new Date().toISOString(),
          items,
        }),
      );
    }
    begin(next);
  }
  function accountChanged() {
    if (progress.mode === "cloud") storage.clearAccountCache();
    history.replaceState(null, "", location.pathname);
    notifyAccountChange();
  }
  async function resolveImport(copy: boolean) {
    if (copy) {
      setImporting(true);
      const latest = await storage.importGuest();
      setProgress(latest);
      setDraft(storage.currentDraft());
      setImporting(false);
      if (latest.mode !== "cloud") return;
    }
    try {
      localStorage.setItem("pte-core.imported." + user.id, "1");
    } catch {
      /* Storage is disabled. */
    }
    setOfferImport(false);
  }
  const review = progress.attempts.find((a) => "review/" + a.id === route);
  const [skill, source] = route.split("/");
  // Old Reading links, including #reading/extra, now open the full PDF collection.
  const material = skill === "writing" && (source === "pdf" || source === "extra") ? source : "all";
  if (route === "session" && draft && ready)
    return (
      <Test
        key={draft.id}
        {...save}
        accountId={user.id}
        draft={draft}
        startSpeaking={speakingLaunch === draft.id}
        update={update}
        finish={finish}
      />
    );
  return (
    <>
      <Header
        route={speakingHistory ? "history" : route}
        attempts={progress.attempts}
        name={user.name}
        edit={() => setProfile(true)}
      />
      <main className="wrap site-main">
        {ready && offerImport && (
          <div className="import-guest">
            <div>
              <strong>Bring your guest practice into this account?</strong>
              <p>
                {draft
                  ? "Copy your guest history and bookmarks."
                  : "Copy your guest history, bookmarks and any unfinished test."}{" "}
                The original copy will stay on this device.
              </p>
            </div>
            <button className="text-btn" disabled={importing} onClick={() => resolveImport(false)}>
              Keep separate
            </button>
            <button className="secondary" disabled={importing} onClick={() => resolveImport(true)}>
              {importing ? "Importing…" : "Import progress"}
            </button>
          </div>
        )}
        {!ready ? (
          <p role="status" className="muted">
            Loading your progress…
          </p>
        ) : route === "history" || speakingHistory ? (
          <History attempts={progress.attempts} draft={visibleDraft} insights={insights} start={start} />
        ) : route === "saved" ? (
          <Saved {...save} start={start} />
        ) : route.startsWith("review/") ? (
          review ? (
            <Review
              key={review.id}
              accountId={user.id}
              attempt={review}
              {...save}
              start={start}
              syncStatus={
                writes
                  ? "Saving attempt…"
                  : !ready
                    ? "Checking backup…"
                    : progress.mode === "cloud"
                      ? "Saved to Neon"
                      : progress.mode === "offline"
                        ? "Neon sync pending"
                        : "Saved in this browser"
              }
            />
          ) : (
            <p>{ready ? "This attempt isn’t available in this browser." : "Loading review…"}</p>
          )
        ) : skills.includes(skill as Skill) ? (
          <SkillPage
            key={skill}
            skill={skill as Skill}
            material={material}
            insights={insights}
            start={start}
          />
        ) : (
          <Home name={user.name} draft={draft} now={now} insights={insights} start={start} />
        )}
      </main>
      {storageMessage && (
        <footer className="wrap">
          <span role="status">{storageMessage}</span>
        </footer>
      )}
      {pending && (
        <StartDialog pending={pending} draft={draft} confirm={confirmStart} close={() => setPending(null)} />
      )}
      {profile && (
        <AccountDialog
          user={user}
          close={() => setProfile(false)}
          onChange={accountChanged}
          busy={!!writes || !ready || importing}
        />
      )}
    </>
  );
}
