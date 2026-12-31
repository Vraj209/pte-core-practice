import { useState, type TouchEvent } from "react";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from "@dnd-kit/core";
import { useCombinedRefs } from "@dnd-kit/utilities";
import { Check, DotsSixVertical, X } from "@phosphor-icons/react";
import type { InputProps } from "./exercise";
import styles from "./reading-blanks.module.css";

// Words in the bank have string IDs. Blanks use their index, including when dragged.
type Source = string | number;
const destination = (id: Source) => (typeof id === "number" ? `blank ${id + 1}` : "the word bank");
const announcements: Announcements = {
  onDragStart: ({ active }) => `Picked up ${active.data.current?.word}.`,
  onDragOver: ({ over }) => (over ? `Over ${destination(over.id)}.` : undefined),
  onDragEnd: ({ over }) => (over ? `Dropped in ${destination(over.id)}.` : "Answer unchanged."),
  onDragCancel: () => "Move cancelled.",
};

type ButtonProps = { word: string; selected: boolean; onClick: () => void };

// Mobile browsers can suppress the first click after a fast drag. Handle taps
// on draggable buttons at touch end, cancelling the synthetic click.
function tap(select: () => void) {
  return (event: TouchEvent<HTMLButtonElement>) => {
    if (!event.cancelable || event.touches.length) return;
    event.preventDefault();
    select();
  };
}

function Blank({
  index,
  measure,
  word,
  selected,
  onClick,
}: ButtonProps & { index: number; measure: string }) {
  const drag = useDraggable({ id: index, data: { word }, disabled: !word });
  const drop = useDroppable({ id: index });
  const ref = useCombinedRefs(drag.setNodeRef, drop.setNodeRef);
  const label = `Blank ${index + 1}`;
  return (
    <button
      ref={ref}
      type="button"
      className={styles.blank}
      data-measure={measure}
      data-filled={!!word}
      data-dragging={drag.isDragging}
      data-over={drop.isOver && !drag.isDragging}
      aria-label={word ? `${label}, ${word}` : label}
      aria-pressed={word ? undefined : selected}
      onClick={onClick}
      onTouchEndCapture={word && !drag.active ? tap(onClick) : undefined}
      {...drag.listeners}
    >
      <span>{word || `(${index + 1})`}</span>
      {word && <X size={14} weight="bold" aria-hidden />}
    </button>
  );
}

function Choice({ word, used, selected, onClick }: ButtonProps & { used: boolean }) {
  const drag = useDraggable({ id: word, data: { word }, disabled: used });
  return (
    <button
      ref={drag.setNodeRef}
      type="button"
      className={styles.word}
      disabled={used}
      data-dragging={drag.isDragging}
      aria-pressed={selected}
      onClick={onClick}
      onTouchEndCapture={!used && !drag.active ? tap(onClick) : undefined}
      {...drag.listeners}
    >
      {used ? <Check weight="bold" aria-hidden /> : <DotsSixVertical weight="bold" aria-hidden />}
      {word}
    </button>
  );
}

type BankProps = { words: string[]; value: string[]; selected: Source | null; select: (id: Source) => void };

function WordBank({ words, value, selected, select }: BankProps) {
  const { active, isOver, setNodeRef } = useDroppable({ id: "bank" });
  const returning = typeof active?.id === "number";
  return (
    <>
      <div
        ref={setNodeRef}
        className={styles.bank}
        role="group"
        aria-label="Word bank"
        data-over={returning && isOver}
      >
        <p aria-live="polite">
          <strong>Word bank</strong> ·{" "}
          {returning
            ? "Drop here to return the word."
            : typeof selected === "number"
              ? `Choose a word for blank ${selected + 1}.`
              : selected
                ? `Choose a blank for “${selected}”.`
                : "Select a filled blank to clear it."}
        </p>
        {words.map((word) => (
          <Choice
            key={word}
            word={word}
            used={value.includes(word)}
            selected={selected === word}
            onClick={() => select(word)}
          />
        ))}
      </div>
      <DragOverlay dropAnimation={null}>
        {active && <span className={styles.preview}>{active.data.current?.word}</span>}
      </DragOverlay>
    </>
  );
}

type Props = Pick<InputProps, "q" | "value" | "change"> & { words: string[] };

export default function ReadingBlanks({ q, words, value, change }: Props) {
  const [selected, setSelected] = useState<Source | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { distance: 5 } }),
  );
  const measure = words.join("\n");

  function place(source: Source, target: number | "bank") {
    setSelected(null);
    if (source === target || (target === "bank" && typeof source === "string")) return;
    const next = q.answers.map((_, i) => value[i] || "");
    // Moving between filled blanks swaps the words. A new bank word replaces the old one.
    if (typeof source === "number") next[source] = target === "bank" ? "" : next[target];
    if (target !== "bank") next[target] = typeof source === "number" ? value[source] : source;
    change(next);
  }

  function drop({ active, over }: DragEndEvent) {
    if (over) place(active.id, typeof over.id === "number" ? over.id : "bank");
  }

  function select(id: Source) {
    if (typeof id === "number") {
      if (typeof selected === "string") return place(selected, id);
      if (value[id]) return place(id, "bank");
    } else if (typeof selected === "number") {
      return place(id, selected);
    }
    setSelected(id === selected ? null : id);
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      accessibility={{ announcements }}
      onDragStart={() => setSelected(null)}
      onDragEnd={drop}
    >
      {q.passage?.split("___").map((text, i) => (
        <span key={i}>
          {text}
          {i < q.answers.length && (
            <Blank
              index={i}
              measure={measure}
              word={value[i] || ""}
              selected={selected === i}
              onClick={() => select(i)}
            />
          )}
        </span>
      ))}
      <WordBank words={words} value={value} selected={selected} select={select} />
    </DndContext>
  );
}
