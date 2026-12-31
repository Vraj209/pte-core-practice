import { completed, index, type Session } from "@/lib/practice";
import { writingDeadline } from "@/lib/writing-timer";
import { Modal } from "./common";

export type PendingStart = {
  fresh: Session;
  progress?: { answered: number; resume: Session | null };
};

export function practiceProgress(fresh: Session, draft: Session | null, completedIds: Set<string>) {
  const active =
    draft && draft.ids.length === fresh.ids.length && fresh.ids.every((id, i) => draft.ids[i] === id)
      ? draft
      : null;
  // A new set has its own progress, even if these questions were answered in an earlier set.
  const timed = active && writingDeadline(active) !== undefined;
  const done = fresh.ids.map((id, i) => {
    if (!active) return completedIds.has(id);
    // Keep an unchecked timed response open with its original deadline.
    if (timed && i === active.position) return false;
    return completed(index.get(id)!, active.responses[id]);
  });
  const answered = done.filter(Boolean).length;
  if (!answered || answered === done.length) return { answered, resume: active };

  const next = done.findIndex((finished, i) => !finished && i >= (active?.position ?? 0));
  const position = next < 0 ? done.indexOf(false) : next;
  return { answered, resume: { ...(active ?? fresh), position } };
}

export function StartDialog({
  pending: { fresh, progress },
  draft,
  confirm,
  close,
}: {
  pending: PendingStart;
  draft: Session | null;
  confirm: (session: Session) => void;
  close: () => void;
}) {
  const resume = progress?.resume;
  const switching = draft && draft.id !== resume?.id;
  const partial = draft?.ids.some((id) => {
    const response = draft.responses[id];
    return response?.some((value) => value.trim()) && !completed(index.get(id)!, response);
  });
  const title = !progress ? "Start another test?" : resume ? "Continue practice?" : "Start a new set?";
  return (
    <Modal title={title} close={close}>
      {progress && (
        <p>
          You’ve completed {progress.answered} of {fresh.ids.length} questions in “{fresh.title}”. A new set
          starts at question 1.
        </p>
      )}
      {draft && (
        <p className={progress ? "start-note" : undefined}>
          {switching
            ? `Completed answers from “${draft.title}” will be saved in History.`
            : "If you start over, your completed answers will be saved in History."}
          {partial && " Partly filled answers will be discarded."}
        </p>
      )}
      <div className={progress ? "modal-actions start-actions" : "modal-actions"}>
        {resume ? (
          <>
            <button className="secondary" onClick={() => confirm(fresh)}>
              Start new set
            </button>
            <button className="primary" onClick={() => confirm(resume)}>
              {progress.answered === fresh.ids.length
                ? "Return to test"
                : `Continue at question ${resume.position + 1}`}
            </button>
          </>
        ) : (
          <>
            <button className="secondary" onClick={close}>
              Cancel
            </button>
            <button className="primary" onClick={() => confirm(fresh)}>
              {progress ? "Start new set" : "Start new test"}
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
