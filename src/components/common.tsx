import { useLayoutEffect, useRef, type ReactNode } from "react";
import {
  ArrowLeft,
  BookmarkSimple,
  BookOpen,
  Headphones,
  Microphone,
  PenNib,
  Shuffle,
  X,
} from "@phosphor-icons/react";
import type { Question } from "@/lib/practice";
import type { Attempt } from "@/lib/storage";

export const icons = {
  listening: Headphones,
  reading: BookOpen,
  speaking: Microphone,
  writing: PenNib,
  mixed: Shuffle,
};

export const speakingStart = {
  aloud: "starts prep",
  repeat: "plays the sentence",
  short: "plays the question",
  situation: "plays the scenario before prep",
};

export type Start = (questions: Question[], title: string, mode?: "practice" | "retry") => void;
export type BookmarkProps = { bookmarks: string[]; toggleBookmark: (q: Question) => void };

export function Wordmark() {
  return (
    <>
      <span className="mark" aria-hidden>
        <i />
        <i />
        <i />
        <i />
      </span>
      PTE Core
    </>
  );
}

export function Brand() {
  return (
    <a href="#practice" className="brand" aria-label="PTE Core practice home">
      <Wordmark />
    </a>
  );
}

export function SkillIcon({ skill }: { skill: Attempt["skill"] }) {
  const Icon = icons[skill];
  return (
    <span className={"skill-icon " + skill}>
      <Icon size={22} weight="regular" />
    </span>
  );
}

export function Save({ q, bookmarks, toggleBookmark }: BookmarkProps & { q: Question }) {
  const saved = bookmarks.includes(q.id);
  const label = saved ? "Remove bookmark" : "Bookmark question";
  return (
    <button
      type="button"
      className={"icon-btn save" + (saved ? " saved" : "")}
      aria-pressed={saved}
      title={label}
      aria-label={label}
      onClick={() => toggleBookmark(q)}
    >
      <BookmarkSimple size={22} weight={saved ? "fill" : "regular"} />
    </button>
  );
}

export function Back({ to = "practice", children = "Practice" }: { to?: string; children?: ReactNode }) {
  return (
    <a className="back" href={"#" + to}>
      <ArrowLeft />
      {children}
    </a>
  );
}

export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  // Close while the dialog is still mounted so the browser restores focus to its trigger.
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = prev;
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="modal-body">
        <div className="section-head">
          <h2>{title}</h2>
          <button className="icon-btn" aria-label="Close dialog" onClick={close}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
