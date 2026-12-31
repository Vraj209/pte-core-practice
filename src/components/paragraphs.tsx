import { useState } from "react";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowCounterClockwise, DotsSixVertical, Plus } from "@phosphor-icons/react";
import { paragraphLetter, shuffle } from "@/lib/practice";
import type { InputProps } from "./exercise";
import styles from "./paragraphs.module.css";

const announcements: Announcements = {
  onDragStart: ({ active }) => `Picked up paragraph at position ${active.data.current?.sortable.index + 1}.`,
  onDragOver: ({ over }) => (over ? `Position ${over.data.current?.sortable.index + 1}.` : undefined),
  onDragEnd: ({ over }) =>
    over ? `Dropped at position ${over.data.current?.sortable.index + 1}.` : "Order unchanged.",
  onDragCancel: () => "Move cancelled. Order unchanged.",
};

type RowProps = {
  sentence: string;
  letter?: string;
  selected: boolean;
  locked: boolean;
  toggle: () => void;
};

function ParagraphRow({ sentence, letter, selected, locked, toggle }: RowProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, index, transform, transition, isDragging } =
    useSortable({ id: sentence, disabled: locked });

  return (
    <li
      ref={setNodeRef}
      className={styles.row}
      data-selected={selected}
      data-dragging={isDragging}
      style={{ transform: CSS.Translate.toString(transform && { ...transform, x: 0 }), transition }}
    >
      <button
        type="button"
        className={styles.sentence}
        aria-pressed={selected}
        disabled={locked}
        onClick={toggle}
        onPointerDown={(event) => {
          // Let touch users scroll on the text and drag from the grip.
          if (event.pointerType === "mouse") listeners?.onPointerDown(event);
        }}
      >
        <span className={styles.position}>{selected ? index + 1 : <Plus weight="bold" aria-hidden />}</span>
        <span>
          {letter && <b>{letter}. </b>}
          {sentence}
        </span>
      </button>
      {!locked && (
        <button
          type="button"
          ref={setActivatorNodeRef}
          className={styles.handle}
          {...attributes}
          {...listeners}
          aria-label={`Move paragraph ${letter ?? index + 1}`}
          title="Drag to move, or press Space and use the arrow keys"
        >
          <DotsSixVertical size={25} weight="bold" aria-hidden />
        </button>
      )}
    </li>
  );
}

export default function Paragraphs({ q, value, change, locked }: InputProps) {
  const [initial] = useState(() => {
    const original = q.options ?? [];
    if (q.section !== "03") return original;
    const mixed = shuffle(original);
    if (mixed.every((s, i) => s === q.answers[i])) mixed.push(mixed.shift()!);
    return mixed;
  });
  const rows = value.length
    ? [...value, ...initial.filter((sentence) => !value.includes(sentence))]
    : initial;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function drop({ active, over }: DragEndEvent) {
    if (locked || !over || active.id === over.id) return;
    // A drop orders the whole list. Tapping can still build a partial answer.
    change(arrayMove(rows, rows.indexOf(String(active.id)), rows.indexOf(String(over.id))));
  }

  return (
    <div className="exercise">
      <div className={styles.header}>
        <p className="instruction">
          {locked ? "Your order" : "Drag the handles to reorder, or tap the sentences in sequence."}
        </p>
        {!locked && (
          <button type="button" className={styles.reset} onClick={() => change([])} disabled={!value.length}>
            <ArrowCounterClockwise size={16} aria-hidden />
            Reset order
          </button>
        )}
      </div>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={drop}
        accessibility={{ announcements }}
      >
        <SortableContext items={rows} strategy={verticalListSortingStrategy}>
          <ol className={styles.list} aria-label="Paragraph order">
            {rows.map((sentence) => {
              const selected = value.includes(sentence);
              return (
                <ParagraphRow
                  key={sentence}
                  sentence={sentence}
                  letter={q.section === "03" ? paragraphLetter(q, sentence) : undefined}
                  selected={selected}
                  locked={locked}
                  toggle={() => change(selected ? value.filter((s) => s !== sentence) : [...value, sentence])}
                />
              );
            })}
          </ol>
        </SortableContext>
      </DndContext>
    </div>
  );
}
