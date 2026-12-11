/** Keeps a chip under the pointer after the row has reflowed. */
export function followChip(
  el: HTMLElement,
  clientX: number,
  clientY: number,
  grabX: number,
  grabY: number,
) {
  el.style.transform = "none";
  const rect = el.getBoundingClientRect();
  const dx = clientX - grabX - rect.left;
  const dy = clientY - grabY - rect.top;
  el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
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
    const rect = chip.getBoundingClientRect();
    return (
      clientY < rect.top || (clientY <= rect.bottom && clientX < rect.left + rect.width / 2)
    );
  });
  if (index < 0) index = others.length;
  return index;
}
