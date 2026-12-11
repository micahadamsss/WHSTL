import { Fragment, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { flushSync } from "react-dom";
import { followChip, insertionIndex } from "./chipDrag";
import {
  BRACKET_CLOSE,
  BRACKET_OPEN,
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
  const color = findCategory(setup, slot)?.color;
  return color ? ({ "--tag-color": color } as CSSProperties) : undefined;
}

/** Pointer-driven reorder; HTML5 drag events are unreliable inside the Tauri webview. */
export function FilenameOrder({ setup, onChange }: FilenameOrderProps) {
  const order = setup.structure;
  const rowRef = useRef<HTMLDivElement>(null);
  const orderRef = useRef(order);
  const dragRef = useRef<{ slot: SlotId; el: HTMLElement; grabX: number; grabY: number } | null>(
    null,
  );
  const [dragging, setDragging] = useState<SlotId | null>(null);
  orderRef.current = order;
  const leftOut: SlotId[] = [
    ...(order.includes("game_tag") ? [] : ["game_tag"]),
    ...setup.categories.filter((c) => !order.includes(c.id)).map((c) => c.id),
  ];

  const startDrag = (slot: SlotId) => (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest(".tag-choice__remove")) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    dragRef.current = {
      slot,
      el: event.currentTarget,
      grabX: event.clientX - rect.left,
      grabY: event.clientY - rect.top,
    };
    setDragging(slot);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Capture is best-effort; moves still arrive while over the chip.
    }
  };

  const moveDrag = (event: PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    const row = rowRef.current;
    if (!drag || !row) return;
    const current = orderRef.current;
    const index = insertionIndex(row, "data-slot", drag.slot, event.clientX, event.clientY);
    const without = current.filter((slot) => slot !== drag.slot);
    let next = [...without.slice(0, index), drag.slot, ...without.slice(index)];
    const open = next.indexOf(BRACKET_OPEN);
    const close = next.indexOf(BRACKET_CLOSE);
    if (open > close && close >= 0) {
      const swapped = [...next];
      swapped[open] = BRACKET_CLOSE;
      swapped[close] = BRACKET_OPEN;
      next = swapped;
    }
    if (next.join() !== current.join()) flushSync(() => onChange(next));
    const el = row.querySelector<HTMLElement>(`[data-slot="${CSS.escape(drag.slot)}"]`) ?? drag.el;
    followChip(el, event.clientX, event.clientY, drag.grabX, drag.grabY);
  };

  const endDrag = () => {
    if (dragRef.current) dragRef.current.el.style.transform = "";
    dragRef.current = null;
    setDragging(null);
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
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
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
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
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
    </div>
  );
}
