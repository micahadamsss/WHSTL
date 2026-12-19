const SHIFT_MS = 180;

function reduceMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function translateOf(el: HTMLElement): { x: number; y: number } {
  const transform = getComputedStyle(el).transform;
  if (!transform || transform === "none") return { x: 0, y: 0 };
  const matrix = new DOMMatrixReadOnly(transform);
  return { x: matrix.m41, y: matrix.m42 };
}

/** Layout box, ignoring a transform that is only following the pointer or finishing a shift. */
function layoutRect(el: HTMLElement): DOMRect {
  const rect = el.getBoundingClientRect();
  const shift = translateOf(el);
  return new DOMRect(rect.left - shift.x, rect.top - shift.y, rect.width, rect.height);
}

/** Keeps a chip under the pointer after the row has reflowed. */
export function followChip(
  el: HTMLElement,
  clientX: number,
  clientY: number,
  grabX: number,
  grabY: number,
) {
  const rect = el.getBoundingClientRect();
  const shift = translateOf(el);
  const dx = shift.x + (clientX - grabX - rect.left);
  const dy = shift.y + (clientY - grabY - rect.top);
  el.style.transition = "none";
  el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
}

/** Positions of the chips before a reorder, keyed by their data attribute. */
export function chipRects(row: HTMLElement, attr: "data-slot" | "data-chip"): Map<string, DOMRect> {
  const rects = new Map<string, DOMRect>();
  for (const chip of row.querySelectorAll<HTMLElement>(`[${attr}]`)) {
    const id = chip.getAttribute(attr);
    if (id) rects.set(id, layoutRect(chip));
  }
  return rects;
}

/** Slides the other chips from their old spots into the new order. */
export function animateChipShift(
  row: HTMLElement,
  attr: "data-slot" | "data-chip",
  before: Map<string, DOMRect>,
  dragging: string,
) {
  if (reduceMotion()) return;
  for (const chip of row.querySelectorAll<HTMLElement>(`[${attr}]`)) {
    const id = chip.getAttribute(attr);
    if (!id || id === dragging) continue;
    const prev = before.get(id);
    if (!prev) continue;
    const next = layoutRect(chip);
    const dx = prev.left - next.left;
    const dy = prev.top - next.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    chip.style.transition = "none";
    chip.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    chip.getBoundingClientRect();
    chip.style.transition = `transform ${SHIFT_MS}ms ease`;
    chip.style.transform = "";
    const clear = (event: TransitionEvent) => {
      if (event.target !== chip || event.propertyName !== "transform") return;
      chip.style.transition = "";
      chip.removeEventListener("transitionend", clear);
    };
    chip.addEventListener("transitionend", clear);
  }
}

/** Eases the dropped chip from the pointer back into its place. */
export function settleChip(el: HTMLElement) {
  const shift = translateOf(el);
  if (reduceMotion() || (Math.abs(shift.x) < 0.5 && Math.abs(shift.y) < 0.5)) {
    el.style.transition = "";
    el.style.transform = "";
    return;
  }
  el.style.transition = "none";
  el.style.transform = `translate3d(${shift.x}px, ${shift.y}px, 0)`;
  el.getBoundingClientRect();
  el.style.transition = `transform ${SHIFT_MS}ms ease`;
  el.style.transform = "";
  const clear = (event: TransitionEvent) => {
    if (event.target !== el || event.propertyName !== "transform") return;
    el.style.transition = "";
    el.removeEventListener("transitionend", clear);
  };
  el.addEventListener("transitionend", clear);
}

/** Index among the other chips where the pointer should drop. */
export function insertionIndex(
  row: HTMLElement,
  attr: "data-slot" | "data-chip",
  dragging: string,
  clientX: number,
  clientY: number,
): number {
  const others = Array.from(row.querySelectorAll<HTMLElement>(`[${attr}]`)).filter(
    (chip) => chip.getAttribute(attr) !== dragging,
  );
  let index = others.findIndex((chip) => {
    const rect = layoutRect(chip);
    return (
      clientY < rect.top || (clientY <= rect.bottom && clientX < rect.left + rect.width / 2)
    );
  });
  if (index < 0) index = others.length;
  return index;
}
