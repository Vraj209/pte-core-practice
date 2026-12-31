import type { AttemptItem } from "./attempts";
import { index, type Session } from "./practice";
import { speakingResultSchema } from "./speaking-report";
import { emailResultSchema } from "./email-rubric";
import { isSummary, summaryResultSchema } from "./summary-score";
import { writingMinutes } from "./writing-timer";

export type Attempt = {
  id: string;
  skill: "listening" | "reading" | "speaking" | "writing" | "mixed";
  title: string;
  completedAt: string;
  seconds: number;
  items: AttemptItem[];
};

export type StorageMode = "local" | "cloud" | "offline";
export type Progress = { attempts: Attempt[]; bookmarks: string[]; mode: StorageMode };
type DraftRecord = { value: Session | null; updatedAt: string };
type Snapshot = Omit<Progress, "mode"> & { removed: string[] };
type Changes = { attempts?: Attempt[]; save?: string[]; remove?: string[]; draft?: DraftRecord };

const maxRequestBytes = 2_000_000;
const encoder = new TextEncoder();

// Validate freshly decoded data before displaying or syncing it. A damaged
// report should not discard the learner's other answers or past attempts.
function validateDraftReports(value?: Session | null) {
  if (value?.summaryDeadlines) {
    value.summaryDeadlines = Object.fromEntries(
      Object.entries(value.summaryDeadlines).filter(
        ([id, time]) =>
          value.ids.includes(id) && isSummary(index.get(id)) && Number.isSafeInteger(time) && time > 0,
      ),
    );
    // Earlier drafts allowed ten minutes for both tasks. Preserve the original start time.
    if (!value.summaryTimerVersion) {
      for (const id of Object.keys(value.summaryDeadlines)) {
        if (index.get(id)?.kind === "spokenSummary" && !value.checked.includes(id))
          value.summaryDeadlines[id] -= (10 - writingMinutes.spokenSummary) * 60_000;
      }
      value.summaryTimerVersion = 2;
    }
  }
  if (value?.summaryResults) {
    value.summaryResults = Object.fromEntries(
      Object.entries(value.summaryResults).filter(
        ([id, result]) =>
          value.ids.includes(id) &&
          value.checked.includes(id) &&
          summaryResultSchema.safeParse(result).success &&
          index.get(id)?.kind === result.kind,
      ),
    );
  }
  if (value?.emailResults) {
    const checked = new Set(value.checked);
    value.emailResults = Object.fromEntries(
      Object.entries(value.emailResults).filter(
        ([id, result]) =>
          checked.has(id) &&
          value.ids.includes(id) &&
          index.get(id)?.section === "email" &&
          emailResultSchema.safeParse(result).success,
      ),
    );
  }
  if (value?.speakingResults === undefined) return;
  const ids = new Set(value.ids);
  const checked = new Set(value.checked);
  value.speakingResults = Object.fromEntries(
    Object.entries(value.speakingResults ?? {}).filter(
      ([id, result]) =>
        ids.has(id) &&
        checked.has(id) &&
        index.get(id)?.skill === "speaking" &&
        speakingResultSchema.safeParse(result).success,
    ),
  );
}

function validateHistoryReports(attempts: Attempt[]) {
  for (const attempt of attempts) {
    for (const item of attempt.items) {
      if (
        item.summaryResult !== undefined &&
        (!summaryResultSchema.safeParse(item.summaryResult).success ||
          index.get(item.questionId)?.kind !== item.summaryResult.kind)
      ) {
        delete item.summaryResult;
      }
      if (
        item.emailResult !== undefined &&
        (index.get(item.questionId)?.section !== "email" ||
          !emailResultSchema.safeParse(item.emailResult).success)
      ) {
        delete item.emailResult;
      }
      if (item.speakingResult === undefined) continue;
      if (
        index.get(item.questionId)?.skill !== "speaking" ||
        !speakingResultSchema.safeParse(item.speakingResult).success
      ) {
        delete item.speakingResult;
      }
    }
  }
}

// A store owns its own cache and write queue. An old tab cannot upload
// account A's local answers as account B after a sign-in change.
export function createPracticeStore(accountId?: string) {
  const suffix = accountId ? "." + accountId : "";
  const key = "pte-core.progress.v1" + suffix;
  const draftKey = "pte-core.draft" + suffix;
  let memory: Snapshot | undefined;
  let needsSync = false;
  let active: (DraftRecord & { pending?: boolean }) | undefined;

  function currentDraft() {
    if (!active) {
      try {
        const raw = JSON.parse(localStorage.getItem(draftKey) || "null");
        if (raw) active = accountId ? raw : { value: raw, updatedAt: new Date(0).toISOString() };
        validateDraftReports(active?.value);
      } catch {
        /* Storage can be unavailable. */
      }
    }
    const value = active?.value;
    if (!value?.ids?.[value.position]) return null;
    if (value.ids.every((id) => index.has(id))) return value;

    // Older drafts can mix PDF questions with removed Reading or email exercises.
    const ids = value.ids.filter((id) => index.has(id));
    if (!ids.length) return null;
    const before = value.ids.slice(0, value.position).filter((id) => index.has(id));
    const position = Math.min(before.length, ids.length - 1);
    const keep = <T>(entries: Record<string, T>) =>
      Object.fromEntries(Object.entries(entries).filter(([id]) => index.has(id)));
    return {
      ...value,
      ids,
      position,
      checked: value.checked.filter((id) => index.has(id)),
      responses: keep(value.responses),
      emailDeadlines: value.emailDeadlines && keep(value.emailDeadlines),
      emailResults: value.emailResults && keep(value.emailResults),
      summaryDeadlines: value.summaryDeadlines && keep(value.summaryDeadlines),
      summaryResults: value.summaryResults && keep(value.summaryResults),
      speakingResults: value.speakingResults && keep(value.speakingResults),
      editing: value.editing === ids[position] ? value.editing : undefined,
    };
  }

  function cacheDraft(record: DraftRecord, pending = false) {
    active = { ...record, pending };
    try {
      localStorage.setItem(draftKey, JSON.stringify(accountId ? active : active.value));
    } catch {
      /* Keep the in-memory copy for this tab. */
    }
  }

  function editDraft(value: Session | null) {
    // Clearing a finished draft and starting its replacement can share one millisecond.
    const timestamp = Math.max(Date.now(), active ? (Date.parse(active.updatedAt) || 0) + 1 : 0);
    cacheDraft({ value, updatedAt: new Date(timestamp).toISOString() }, !!accountId);
  }

  function pendingDraft(): DraftRecord | undefined {
    if (!active?.pending || !accountId) return;
    return { value: currentDraft(), updatedAt: active.updatedAt };
  }

  function syncedDraft(record?: DraftRecord) {
    if (record && record.updatedAt === active?.updatedAt) cacheDraft(record);
  }

  function read(): Snapshot {
    if (memory) return memory;
    try {
      const stored = JSON.parse(localStorage.getItem(key) || "null");
      if (Array.isArray(stored?.attempts) && Array.isArray(stored.bookmarks)) {
        validateHistoryReports(stored.attempts);
        return { ...stored, removed: Array.isArray(stored.removed) ? stored.removed : [] };
      }
    } catch {
      // A blocked or invalid browser cache must not prevent a practice session.
    }
    return { attempts: [], bookmarks: [], removed: [] };
  }

  function cachedProgress(): Pick<Progress, "attempts" | "bookmarks"> {
    const { attempts, bookmarks } = read();
    return { attempts, bookmarks };
  }

  function write(snapshot: Snapshot) {
    try {
      localStorage.setItem(key, JSON.stringify(snapshot));
      memory = undefined;
    } catch {
      memory = snapshot;
    }
  }

  // Preserve the order of rapid toggles and let the first request establish
  // the browser's cookie before future requests leave this tab.
  let queue = Promise.resolve();
  function enqueue<T>(task: () => Promise<T>) {
    const result = queue.then(task);
    queue = result.then(
      () => {},
      () => {},
    );
    return result;
  }

  async function request(changes?: Changes): Promise<Progress & { draft?: DraftRecord | null }> {
    const empty = { attempts: [], bookmarks: [] };
    try {
      const body = changes && JSON.stringify(changes);
      if (body && encoder.encode(body).length > maxRequestBytes) return { ...empty, mode: "offline" };
      const response = await fetch("/api/progress", {
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
        headers: {
          ...(accountId && { "X-Practice-Account": accountId }),
          ...(changes && { "Content-Type": "application/json" }),
        },
        ...(changes && {
          method: "POST",
          body,
        }),
      });
      if (response.status === 401 && typeof window !== "undefined") {
        window.dispatchEvent(new Event("pte-session-changed"));
      }
      if (response.ok) {
        const data = await response.json();
        if (data.mode === "local") return { ...empty, mode: "local" };
        if (
          data.mode === "cloud" &&
          (changes || (Array.isArray(data.attempts) && Array.isArray(data.bookmarks)))
        ) {
          if (!changes) {
            validateHistoryReports(data.attempts);
            validateDraftReports(data.draft?.value);
          }
          return { ...empty, ...data };
        }
      }
    } catch {
      // Changes remain in the browser and are reconciled on the next load.
    }
    return { ...empty, mode: "offline" };
  }

  // The API limits both the number of attempts and the UTF-8 size of the request.
  // One unusually large attempt must not prevent smaller ones from syncing.
  async function upload(attempts: Attempt[]): Promise<StorageMode> {
    const overhead = JSON.stringify({ attempts: [] }).length;
    let batch: Attempt[] = [];
    let bytes = overhead;
    let oversized = false;
    for (const attempt of attempts) {
      const size = encoder.encode(JSON.stringify(attempt)).length;
      if (size + overhead > maxRequestBytes) {
        oversized = true;
        continue;
      }
      if (batch.length && (batch.length === 25 || bytes + size + 1 > maxRequestBytes)) {
        const { mode } = await request({ attempts: batch });
        if (mode !== "cloud") return mode;
        batch = [];
        bytes = overhead;
      }
      bytes += size + (batch.length ? 1 : 0);
      batch.push(attempt);
    }
    const mode = batch.length ? (await request({ attempts: batch })).mode : "cloud";
    return oversized ? "offline" : mode;
  }

  function confirmRemovals(ids: string[]) {
    if (!ids.length) return;
    const latest = read();
    write({ ...latest, removed: latest.removed.filter((id) => !ids.includes(id)) });
  }

  async function reconcile(): Promise<StorageMode> {
    const remote = await request();
    if (remote.mode !== "cloud") return remote.mode;
    const device = read();
    const merged = new Map(remote.attempts.map((attempt) => [attempt.id, attempt]));
    const missing: Attempt[] = [];
    for (const attempt of device.attempts) {
      if (merged.has(attempt.id)) continue;
      merged.set(attempt.id, attempt);
      missing.push(attempt);
    }
    const attempts = [...merged.values()].sort(
      (a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt),
    );
    const save = device.bookmarks.filter((id) => !remote.bookmarks.includes(id));
    const remove = device.removed.filter((id) => remote.bookmarks.includes(id));
    const bookmarks = [...new Set([...device.bookmarks, ...remote.bookmarks])].filter(
      (id) => !remove.includes(id),
    );
    write({ attempts, bookmarks, removed: remove });

    if (accountId) {
      currentDraft();
      if (remote.draft && (!active || remote.draft.updatedAt > active.updatedAt)) cacheDraft(remote.draft);
      // A submitted attempt always wins over a stale draft for the same session.
      if (active?.value && merged.has(active.value.id)) editDraft(null);
    }
    const draft = pendingDraft();
    const mode = await upload(missing);
    if (mode !== "cloud" || (!save.length && !remove.length && !draft)) return mode;
    const result = await request({ save, remove, draft });
    if (result.mode === "cloud") {
      syncedDraft(draft);
      confirmRemovals(remove);
    }
    return result.mode;
  }

  // A successful bookmark update must not mask a failed attempt upload. Reconcile
  // on the next write or load, including when a server gains a database mid-tab.
  async function sync(changes?: Changes): Promise<StorageMode> {
    let mode: StorageMode;
    if (!changes || needsSync) {
      mode = await reconcile();
    } else {
      mode = (await request(changes)).mode;
      if (mode === "cloud") {
        if (changes.remove) confirmRemovals(changes.remove);
        syncedDraft(changes.draft);
      }
    }
    needsSync = mode !== "cloud";
    return mode;
  }

  function loadProgress(): Promise<Progress> {
    return enqueue(async () => {
      const mode = await sync();
      return { ...cachedProgress(), mode };
    });
  }

  function saveAttempt(attempt: Attempt): Promise<StorageMode> {
    const device = read();
    if (!device.attempts.some((entry) => entry.id === attempt.id)) {
      write({ ...device, attempts: [attempt, ...device.attempts] });
    }
    if (currentDraft()?.id === attempt.id) editDraft(null);
    const draft = pendingDraft();
    return enqueue(() => sync({ attempts: [attempt], draft }));
  }

  function setBookmark(questionId: string, saved: boolean): Promise<StorageMode> {
    const device = read();
    const bookmarks = device.bookmarks.filter((id) => id !== questionId);
    // Retain offline deletions so that a cloud copy cannot resurrect a bookmark.
    const removed = device.removed.filter((id) => id !== questionId);
    if (saved) bookmarks.unshift(questionId);
    else removed.push(questionId);
    write({ ...device, bookmarks, removed });
    return enqueue(() => sync(saved ? { save: [questionId] } : { remove: [questionId] }));
  }

  function flushDraft() {
    return enqueue(async () => {
      const draft = pendingDraft();
      if (draft) return sync({ draft });
      return needsSync ? ("offline" as const) : ("cloud" as const);
    });
  }

  // Explicit, idempotent copy from this browser. Never infer an account link
  // from an email address, a user's display name or another account's cache.
  async function importGuest() {
    if (!accountId) throw new Error("Sign in before importing.");
    const guest = createPracticeStore();
    const local = guest.cachedProgress();
    const current = read();
    const seen = new Set(current.attempts.map((a) => a.id));
    write({
      ...current,
      attempts: [...current.attempts, ...local.attempts.filter((a) => !seen.has(a.id))],
      bookmarks: [
        ...new Set([...current.bookmarks, ...local.bookmarks.filter((id) => !current.removed.includes(id))]),
      ],
    });
    const draft = guest.currentDraft();
    if (draft && !currentDraft() && !seen.has(draft.id)) editDraft(draft);
    return loadProgress();
  }

  function clearAccountCache() {
    if (!accountId) return;
    try {
      localStorage.removeItem(key);
      localStorage.removeItem(draftKey);
    } catch {
      /* Browser storage is disabled. */
    }
  }

  return {
    cachedProgress,
    loadProgress,
    saveAttempt,
    setBookmark,
    currentDraft,
    editDraft,
    flushDraft,
    importGuest,
    clearAccountCache,
  };
}

export const { cachedProgress, loadProgress, saveAttempt, setBookmark } = createPracticeStore();
