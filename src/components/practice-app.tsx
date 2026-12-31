"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check } from "@phosphor-icons/react";
import { Header, Home, SkillPage } from "@/components/dashboard";
import { Modal, type Start } from "@/components/common";
import { History, Review, Saved } from "@/components/review";
import { Test } from "@/components/session";
import { completed, index, newId, skills, type Session, type Skill } from "@/lib/practice";
import { buildInsights } from "@/lib/insights";
import { assessDraftItem } from "@/lib/attempts";
import { AccountDialog } from "./account";
import { practiceProgress, StartDialog, type PendingStart } from "./practice-start";
import { createPracticeStore, type Attempt, type Progress, type StorageMode } from "@/lib/storage";

const status = {
  local: "Progress is saved in this browser.",
  offline: "Neon sync pending. Keep this browser’s data until the next sync.",
  cloud: "Progress is backed up to Neon for this browser.",
};
const nameKey = "pte-core.name";
const identityKey = "pte-core.session-change";
const getRoute = () => location.hash.slice(1) || "practice";
function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Session remains usable in memory. */
  }
}

type User = { id: string; name: string; email: string };
export function PracticeApp({ user, authEnabled }: { user: User | null; authEnabled: boolean }) {
  const [name, setName] = useState(user?.name || "");
  const storage = useMemo(() => createPracticeStore(user?.id), [user?.id]);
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
  const [pending, setPending] = useState<PendingStart | null>(null);
  const [ready, setReady] = useState(false);
  const [writes, setWrites] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  const visibleDraft = route === "session" ? null : draft;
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
    if (progress.mode !== "offline") return;
    const retry = window.setInterval(() => {
      if (navigator.onLine && !document.hidden) void refreshProgress();
    }, 30000);
    return () => window.clearInterval(retry);
  }, [progress.mode, refreshProgress]);

  useEffect(() => {
    setNow(new Date());
    const navigate = () => {
      setRoute(getRoute());
      setPending(null);
      setProfile(false);
      window.scrollTo(0, 0);
    };
    navigate();
    window.addEventListener("hashchange", navigate);
    try {
      if (!user) setName(localStorage.getItem(nameKey)?.trim() || "");
      if (user && !localStorage.getItem("pte-core.imported." + user.id)) {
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
    const reload = () => location.reload();
    const changed = (event: StorageEvent) => {
      if (event.key === identityKey) reload();
    };
    const focus = () => {
      if (getRoute() !== "session") void refreshProgress();
    };
    window.addEventListener("storage", changed);
    window.addEventListener("pte-session-changed", reload);
    window.addEventListener("online", refreshProgress);
    window.addEventListener("focus", focus);
    return () => {
      window.clearTimeout(timer.current);
      window.removeEventListener("storage", changed);
      window.removeEventListener("pte-session-changed", reload);
      window.removeEventListener("online", refreshProgress);
      window.removeEventListener("focus", focus);
      window.removeEventListener("hashchange", navigate);
    };
  }, [refreshProgress, storage, user]);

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
    if (!timerOnly || !user) storage.editDraft(d);
    setDraft(d);
    if (user && !timerOnly) {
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
    if (user && timer.current !== undefined) {
      window.clearTimeout(timer.current);
      timer.current = undefined;
      void trackSave(storage.flushDraft());
    }
  }, [route, ready, draft, user, storage]);
  function begin(d: Session) {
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
  const storageMessage = writes
    ? "Saving changes…"
    : !ready
      ? "Checking progress…"
      : user && progress.mode === "cloud"
        ? "Progress saved to your account."
        : status[progress.mode];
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
    if (user && progress.mode === "cloud") storage.clearAccountCache();
    store(identityKey, newId());
    location.replace("#practice");
    location.reload();
  }
  async function resolveImport(copy: boolean) {
    if (!user) return;
    if (copy) {
      setImporting(true);
      const latest = await storage.importGuest();
      setProgress(latest);
      setDraft(storage.currentDraft());
      setImporting(false);
      if (latest.mode !== "cloud") return;
    }
    store("pte-core.imported." + user.id, "1");
    setOfferImport(false);
  }
  const review = progress.attempts.find((a) => "review/" + a.id === route);
  const [skill, source] = route.split("/");
  // Old Reading links, including #reading/extra, now open the full PDF collection.
  const material = skill === "writing" && (source === "pdf" || source === "extra") ? source : "all";
  if (route === "session" && draft && (!user || ready))
    return (
      <Test key={draft.id} {...save} accountId={user?.id} draft={draft} update={update} finish={finish} />
    );
  return (
    <>
      <Header
        route={route}
        attempts={progress.attempts}
        name={name}
        showSignIn={authEnabled && !user}
        edit={() => setProfile(true)}
      />
      <main className="wrap site-main">
        {user && ready && offerImport && (
          <div className="import-guest">
            <div>
              <strong>Bring your guest practice into this account?</strong>
              <p>
                {draft
                  ? "Copy your guest history and bookmarks."
                  : "Copy your guest history, bookmarks and any unfinished test."}{" "}
                Your guest progress will stay available on this device.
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
        {user && !ready ? (
          <p role="status" className="muted">
            Loading your progress…
          </p>
        ) : route === "history" ? (
          <History attempts={progress.attempts} insights={insights} start={start} />
        ) : route === "saved" ? (
          <Saved {...save} start={start} />
        ) : route.startsWith("review/") ? (
          review ? (
            <Review
              key={review.id}
              accountId={user?.id}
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
          <Home name={name} draft={draft} now={now} insights={insights} start={start} />
        )}
      </main>
      <footer className="wrap">
        <span>Independent PTE Core practice</span>
        <span role="status">{storageMessage}</span>
      </footer>
      {pending && (
        <StartDialog pending={pending} draft={draft} confirm={confirmStart} close={() => setPending(null)} />
      )}
      {profile && authEnabled && (
        <AccountDialog
          user={user}
          close={() => setProfile(false)}
          onChange={accountChanged}
          busy={!!writes || !ready || importing}
        />
      )}
      {profile && !authEnabled && (
        <Modal title="Your profile" close={() => setProfile(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const next = String(new FormData(e.currentTarget).get("display")).trim();
              if (!next) return;
              store(nameKey, next);
              setName(next);
              setProfile(false);
            }}
          >
            <label>
              Display name
              <input
                className="field"
                name="display"
                defaultValue={name}
                required
                maxLength={32}
                pattern=".*\S.*"
              />
            </label>
            <p className="muted">{storageMessage} Your name and unfinished test stay on this device.</p>
            <button className="primary wide">
              <Check />
              Save changes
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}
