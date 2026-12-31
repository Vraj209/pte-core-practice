import { index, type Question, type Session } from "./practice";
import { isSummary } from "./summary-score";

export const writingMinutes = { email: 9, summary: 10, spokenSummary: 8 } as const;

export function writingLimit(q: Question) {
  if (q.kind === "email") return writingMinutes.email * 60;
  return isSummary(q) ? writingMinutes[q.kind] * 60 : 0;
}

function activeTimer(draft: Session) {
  const id = draft.ids[draft.position];
  const q = index.get(id);
  if (!q) return;
  const limit = writingLimit(q);
  if (!limit || draft.checked.includes(id)) return;
  return { id, limit, key: q.kind === "email" ? "emailDeadlines" : "summaryDeadlines" } as const;
}

export function writingDeadline(draft: Session) {
  const timer = activeTimer(draft);
  return timer && draft[timer.key]?.[timer.id];
}

// Absolute deadlines survive navigation, reloading and throttled background tabs.
export function startWritingTimer(draft: Session, now: number): Session {
  const timer = activeTimer(draft);
  if (!timer || draft[timer.key]?.[timer.id] != null) return draft;
  const { id, key, limit } = timer;
  return {
    ...draft,
    ...(key === "summaryDeadlines" && { summaryTimerVersion: 2 as const }),
    [key]: { ...draft[key], [id]: now + limit * 1000 },
  };
}

export function writingSecondsLeft(deadline: number, now: number, limit = writingMinutes.summary * 60) {
  return Math.max(0, Math.min(limit, Math.ceil((deadline - now) / 1000)));
}
