import { Fragment, useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { flushSync } from "react-dom";
import { animateChipShift, chipRects, followChip, insertionIndex, settleChip } from "./chipDrag";
import {
  BRACKET_CLOSE,
  BRACKET_OPEN,
  exampleFilename,
  exampleFilenameParts,
  findCategory,
  separatorGlyph,
  slotLabel,
  type SlotId,
  type TagSetup,
} from "../tagging/model";
import { TagChip } from "./TagChip";
import "./tagging.css";

type FilenameOrderProps = {
  setup: TagSetup;
  onChange: (order: SlotId[]) => void;
};

function chipStyle(setup: TagSetup, slot: SlotId): CSSProperties | undefined {
  const color = slot === "game_tag" ? setup.gameTagColor : findCategory(setup, slot)?.color;
  return color ? ({ "--tag-color": color } as CSSProperties) : undefined;
}

/** Colored sample name that follows the chips above it. */
export function FilenameExample({ setup }: { setup: TagSetup }) {
  const parts = exampleFilenameParts(setup);
  const sep = separatorGlyph(setup.separator);
  return (
    <span className="filename-example" aria-label={exampleFilename(setup)}>
      {parts.map((part, index) => (
        <Fragment key={`${part.slot ?? "part"}-${index}`}>
          {index > 0 && (
            <span className="filename-example__sep" aria-hidden>
              {sep}
            </span>
          )}
          <span
            className={
              part.slot === "custom"
                ? "filename-example__part filename-example__part--custom"
                : "filename-example__part"
            }
            style={part.color ? ({ "--tag-color": part.color } as CSSProperties) : undefined}
          >
            {part.text}
          </span>
        </Fragment>
      ))}
      <span className="filename-example__ext">.mp4</span>
    </span>
  );
}

/** Pointer-driven reorder; HTML5 drag events are unreliable inside the Tauri webview. */
export function FilenameOrder({ setup, onChange }: FilenameOrderProps) {
  const order = setup.structure;
  const rowRef = useRef<HTMLDivElement>(null);
  const orderRef = useRef(order);
  const dragRef = useRef<{
    slot: SlotId;
    el: HTMLElement;
    grabX: number;
    grabY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const stopListen = useRef<(() => void) | null>(null);
  const [dragging, setDragging] = useState<SlotId | null>(null);
  orderRef.current = order;
  const leftOut: SlotId[] = [
    ...(order.includes("game_tag") ? [] : ["game_tag"]),
    ...setup.categories.filter((c) => !order.includes(c.id)).map((c) => c.id),
  ];

  const endDrag = () => {
    stopListen.current?.();
    stopListen.current = null;
    document.body.classList.remove("chip-dragging");
    const drag = dragRef.current;
    const el =
      (drag && rowRef.current?.querySelector<HTMLElement>(`[data-slot="${CSS.escape(drag.slot)}"]`)) ||
      drag?.el;
    if (el && drag?.moved) settleChip(el);
    else if (el) {
      el.style.transition = "";
      el.style.transform = "";
    }
    dragRef.current = null;
    setDragging(null);
  };

  useEffect(
    () => () => {
      stopListen.current?.();
      document.body.classList.remove("chip-dragging");
    },
    [],
  );

  const startDrag = (slot: SlotId) => (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest(".tag-choice__remove")) return;
    event.preventDefault();
    stopListen.current?.();
    const rect = event.currentTarget.getBoundingClientRect();
    dragRef.current = {
      slot,
      el: event.currentTarget,
      grabX: event.clientX - rect.left,
      grabY: event.clientY - rect.top,
      originX: event.clientX,
      originY: event.clientY,
      moved: false,
    };
    const onMove = (moveEvent: globalThis.PointerEvent) => {
      const drag = dragRef.current;
      const row = rowRef.current;
      if (!drag || !row) return;
      const distance = Math.hypot(moveEvent.clientX - drag.originX, moveEvent.clientY - drag.originY);
      if (!drag.moved && distance < 4) return;
      if (!drag.moved) {
        drag.moved = true;
        setDragging(drag.slot);
        document.body.classList.add("chip-dragging");
      }
      const current = orderRef.current;
      const index = insertionIndex(row, "data-slot", drag.slot, moveEvent.clientX, moveEvent.clientY);
      const without = current.filter((item) => item !== drag.slot);
      let next = [...without.slice(0, index), drag.slot, ...without.slice(index)];
      const open = next.indexOf(BRACKET_OPEN);
      const close = next.indexOf(BRACKET_CLOSE);
      if (open > close && close >= 0) {
        const swapped = [...next];
        swapped[open] = BRACKET_CLOSE;
        swapped[close] = BRACKET_OPEN;
        next = swapped;
      }
      if (next.join() !== current.join()) {
        const before = chipRects(row, "data-slot");
        flushSync(() => onChange(next));
        animateChipShift(row, "data-slot", before, drag.slot);
      }
      const el = row.querySelector<HTMLElement>(`[data-slot="${CSS.escape(drag.slot)}"]`) ?? drag.el;
      followChip(el, moveEvent.clientX, moveEvent.clientY, drag.grabX, drag.grabY);
    };
    const onUp = () => endDrag();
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

  return (
    <div className="filename-order-wrap">
      <span className="setup-hint">
        Tags inside [ ] follow the order you click them. Tags outside keep their spot.
      </span>
      <div className="filename-order" ref={rowRef}>
        {order.map((slot, index) => {
          const bracket = slot === BRACKET_OPEN || slot === BRACKET_CLOSE;
          return (
            <Fragment key={slot}>
              {index > 0 && (
                <span className="filename-order__sep" aria-hidden>
                  {separatorGlyph(setup.separator)}
                </span>
              )}
              {bracket ? (
                <span
                  role="button"
                  tabIndex={0}
                  data-slot={slot}
                  className={
                    dragging === slot
                      ? "filename-order__bracket filename-order__bracket--dragging"
                      : "filename-order__bracket"
                  }
                  aria-label={slot === BRACKET_OPEN ? "Bracket start" : "Bracket end"}
                  onPointerDown={startDrag(slot)}
                >
                  {slot === BRACKET_OPEN ? "[" : "]"}
                </span>
              ) : (
                <TagChip
                  role="button"
                  tabIndex={0}
                  data-slot={slot}
                  style={chipStyle(setup, slot)}
                  className={
                    dragging === slot
                      ? "filename-order__chip filename-order__chip--dragging"
                      : "filename-order__chip"
                  }
                  onPointerDown={startDrag(slot)}
                  onRemove={() => onChange(order.filter((item) => item !== slot))}
                  removeLabel={`Leave ${slotLabel(setup, slot)} out of the filename`}
                >
                  {slotLabel(setup, slot)}
                </TagChip>
              )}
            </Fragment>
          );
        })}
      </div>
      {leftOut.length > 0 && (
        <div className="filename-order__left-out">
          <span className="setup-hint">Not in filename:</span>
          {leftOut.map((slot) => (
            <TagChip
              key={slot}
              className="filename-order__add"
              style={chipStyle(setup, slot)}
              onClick={() => onChange(slot === "game_tag" ? [slot, ...order] : [...order, slot])}
            >
              + {slotLabel(setup, slot)}
            </TagChip>
          ))}
        </div>
      )}
      <div className="filename-order__example">
        <span className="setup-hint">Example</span>
        <FilenameExample setup={setup} />
      </div>
    </div>
  );
}
