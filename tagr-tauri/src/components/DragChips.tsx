import { Fragment, useEffect, useRef, useState, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { animateChipShift, chipRects, followChip, insertionIndex, settleChip } from "./chipDrag";

export type ChipDragProps = {
  "data-chip": string;
  role: "button";
  className: string;
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
  onClickCapture: (event: MouseEvent<HTMLElement>) => void;
};

type DragChipsProps = {
  values: string[];
  className: string;
  onReorder: (next: string[]) => void;
  render: (value: string, drag: ChipDragProps) => ReactNode;
};

/** Reorders chips with the pointer. A click that didn't move still reaches the chip. */
export function DragChips({ values, className, onReorder, render }: DragChipsProps) {
  const rowRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef<string | null>(null);
  const chipRef = useRef<HTMLElement | null>(null);
  const moved = useRef(false);
  const origin = useRef({ x: 0, y: 0 });
  const grab = useRef({ x: 0, y: 0 });
  const valuesRef = useRef(values);
  const [dragging, setDragging] = useState<string | null>(null);
  valuesRef.current = values;

  const stopListen = useRef<(() => void) | null>(null);

  const release = () => {
    stopListen.current?.();
    stopListen.current = null;
    document.body.classList.remove("chip-dragging");
    const id = draggingRef.current;
    const el =
      (id && rowRef.current?.querySelector<HTMLElement>(`[data-chip="${CSS.escape(id)}"]`)) ||
      chipRef.current;
    if (el && moved.current) settleChip(el);
    else if (el) {
      el.style.transition = "";
      el.style.transform = "";
    }
    chipRef.current = null;
    draggingRef.current = null;
    setDragging(null);
  };

  useEffect(
    () => () => {
      stopListen.current?.();
      document.body.classList.remove("chip-dragging");
    },
    [],
  );

  const start = (value: string) => (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest(".tag-choice__remove, .tag-choice__key, .tag-choice__count")) return;
    stopListen.current?.();
    stopListen.current = null;
    moved.current = false;
    origin.current = { x: event.clientX, y: event.clientY };
    const rect = event.currentTarget.getBoundingClientRect();
    grab.current = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    chipRef.current = event.currentTarget;
    draggingRef.current = value;
    const onMove = (moveEvent: PointerEvent) => {
      const id = draggingRef.current;
      const row = rowRef.current;
      if (!id || !row) return;
      const distance = Math.hypot(
        moveEvent.clientX - origin.current.x,
        moveEvent.clientY - origin.current.y,
      );
      if (!moved.current && distance < 4) return;
      if (!moved.current) {
        moved.current = true;
        setDragging(id);
        document.body.classList.add("chip-dragging");
      }
      const index = insertionIndex(row, "data-chip", id, moveEvent.clientX, moveEvent.clientY);
      const without = valuesRef.current.filter((item) => item !== id);
      const next = [...without.slice(0, index), id, ...without.slice(index)];
      if (next.join("\0") !== valuesRef.current.join("\0")) {
        const before = chipRects(row, "data-chip");
        flushSync(() => onReorder(next));
        animateChipShift(row, "data-chip", before, id);
      }
      const el = row.querySelector<HTMLElement>(`[data-chip="${CSS.escape(id)}"]`);
      if (el) followChip(el, moveEvent.clientX, moveEvent.clientY, grab.current.x, grab.current.y);
    };
    const onUp = () => release();
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    stopListen.current = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Window listeners still follow the pointer if capture is unavailable.
    }
  };

  const end = () => release();

  return (
    <div ref={rowRef} className={className}>
      {values.map((value) => (
        <Fragment key={value}>
        {render(value, {
          "data-chip": value,
          role: "button",
          className:
            dragging === value
              ? "tag-choice--draggable tag-choice--dragging"
              : "tag-choice--draggable",
          onPointerDown: start(value),
          onPointerUp: end,
          onPointerCancel: end,
          onClickCapture: (event) => {
            if (!moved.current) return;
            moved.current = false;
            event.preventDefault();
            event.stopPropagation();
          },
        })}
        </Fragment>
      ))}
    </div>
  );
}
