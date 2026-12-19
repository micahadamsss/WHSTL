import { useLayoutEffect, useRef, useState } from "react";
import { findCategory, orderedTags, type AppliedTag, type TagSetup } from "../tagging/model";
import { TagChip } from "./TagChip";
import "./tagging.css";

type TagBubblesProps = {
  setup: TagSetup;
  tags: AppliedTag[];
  onRemove: (index: number) => void;
  /** Bumped after a rename so every bubble plays the same motion together. */
  renamePulse?: number;
  /** Changes when the selected clip changes, so leftover rename chips can clear. */
  clipKey?: string | null;
};

type Row = {
  key: string;
  tag: AppliedTag & { index: number };
};

type Ghost = Row & { left: number; top: number };

const MOVE = "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)";

/** Rename gathers the chips, then the clip advances. */
export const PLAY_RENAME_COLLECT = true;
export const RENAME_COLLECT_MS = 560;
const GATHER_MS = 320;
const FADE_MS = 180;

function keyed(setup: TagSetup, tags: AppliedTag[]): Row[] {
  const seen = new Map<string, number>();
  return orderedTags(setup, tags).map((tag) => {
    const base = `${tag.category}::${tag.value}`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return { key: `${base}::${count}`, tag };
  });
}

function mergeHold(previous: Row[], current: Row[]): Row[] {
  const currentKeys = new Set(current.map((row) => row.key));
  const currentByKey = new Map(current.map((row) => [row.key, row]));
  const rows: Row[] = [];
  const seen = new Set<string>();
  for (const row of previous) {
    if (currentKeys.has(row.key)) {
      rows.push(currentByKey.get(row.key)!);
      seen.add(row.key);
    } else {
      rows.push(row);
    }
  }
  for (const row of current) {
    if (!seen.has(row.key)) rows.push(row);
  }
  return rows;
}

function readBoxes(row: HTMLElement) {
  const boxes = new Map<string, DOMRect>();
  for (const el of row.querySelectorAll<HTMLElement>("[data-key]")) {
    if (el.classList.contains("tag-bubbles__chip--out")) continue;
    boxes.set(el.dataset.key!, el.getBoundingClientRect());
  }
  return boxes;
}

function slide(el: HTMLElement, dx: number, dy: number) {
  el.style.transition = "none";
  el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
  return () => {
    el.style.transition = MOVE;
    el.style.transform = "translate3d(0, 0, 0)";
    const clear = (event: TransitionEvent) => {
      if (event.propertyName !== "transform") return;
      el.style.transition = "";
      el.style.transform = "";
      el.removeEventListener("transitionend", clear);
    };
    el.addEventListener("transitionend", clear);
  };
}

export function TagBubbles({
  setup,
  tags,
  onRemove,
  renamePulse = 0,
  clipKey = null,
}: TagBubblesProps) {
  const current = keyed(setup, tags);
  const signature = current.map((row) => row.key).join("|");
  const previous = useRef(current);
  const seen = useRef(signature);
  const boxes = useRef(new Map<string, DOMRect>());
  const heldBoxes = useRef(new Map<string, DOMRect>());
  const slotRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const [ghosts, setGhosts] = useState<Ghost[]>([]);
  const [outgoing, setOutgoing] = useState<Row[] | null>(null);
  const [fresh, setFresh] = useState<string[]>([]);
  const [renamed, setRenamed] = useState(false);
  const [cleared, setCleared] = useState(false);
  const skipRenameMotion = useRef(false);
  const clipSeen = useRef(clipKey);
  const pulseSeen = useRef(renamePulse);
  if (renamePulse !== pulseSeen.current) {
    pulseSeen.current = renamePulse;
    if (PLAY_RENAME_COLLECT && renamePulse !== 0) skipRenameMotion.current = true;
  }

  useLayoutEffect(() => {
    if (seen.current === signature) return;
    if (skipRenameMotion.current) {
      seen.current = signature;
      previous.current = current;
      setGhosts([]);
      setOutgoing(null);
      setFresh([]);
      skipRenameMotion.current = false;
      return;
    }
    const prev = previous.current;
    const prevKeys = new Set(prev.map((row) => row.key));
    const nextKeys = new Set(current.map((row) => row.key));
    const removed = prev.filter((row) => !nextKeys.has(row.key));
    const added = current.filter((row) => !prevKeys.has(row.key));
    seen.current = signature;
    previous.current = current;

    const row = rowRef.current;
    if (removed.length > 0 && added.length > 0) {
      heldBoxes.current = new Map();
      setGhosts([]);
      setFresh([]);
      setOutgoing(prev);
      if (row) boxes.current = readBoxes(row);
      return;
    }

    setOutgoing(null);

    if (removed.length > 0 && row) {
      const rowBox = row.getBoundingClientRect();
      const before = readBoxes(row);
      heldBoxes.current = before;
      setFresh([]);
      setGhosts(
        removed.flatMap((item) => {
          const box = before.get(item.key);
          if (!box) return [];
          return [{ ...item, left: box.left - rowBox.left, top: box.top - rowBox.top }];
        }),
      );
      return;
    }

    if (added.length > 0 && row) {
      const layout = readBoxes(row);
      const start: Array<() => void> = [];
      for (const el of row.querySelectorAll<HTMLElement>("[data-key]")) {
        const before = boxes.current.get(el.dataset.key!);
        const now = layout.get(el.dataset.key!);
        if (!before || !now) continue;
        const dx = before.left - now.left;
        const dy = before.top - now.top;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
        start.push(slide(el, dx, dy));
      }
      if (start.length) void row.offsetWidth;
      start.forEach((run) => run());
      boxes.current = layout;
      setFresh(added.map((item) => item.key));
    } else {
      setFresh([]);
      if (row) boxes.current = readBoxes(row);
    }

    setGhosts([]);
    // `current` is the row list for this signature.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  useLayoutEffect(() => {
    if (ghosts.length === 0) return;
    const row = rowRef.current;
    const before = heldBoxes.current;
    if (!row || before.size === 0) return;
    const layout = readBoxes(row);
    const start: Array<() => void> = [];
    for (const el of row.querySelectorAll<HTMLElement>("[data-key]")) {
      if (el.classList.contains("tag-bubbles__chip--out")) continue;
      const old = before.get(el.dataset.key!);
      const now = layout.get(el.dataset.key!);
      if (!old || !now) continue;
      const dx = old.left - now.left;
      const dy = old.top - now.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      start.push(slide(el, dx, dy));
    }
    if (start.length) void row.offsetWidth;
    start.forEach((run) => run());
    heldBoxes.current = new Map();
    boxes.current = layout;
    const timer = window.setTimeout(() => setGhosts([]), 240);
    return () => window.clearTimeout(timer);
  }, [ghosts]);

  useLayoutEffect(() => {
    if (!outgoing) return;
    const layer = slotRef.current?.querySelector(".tag-bubbles--leave");
    if (!layer) return;
    const done = () => setOutgoing(null);
    layer.addEventListener("animationend", done);
    return () => layer.removeEventListener("animationend", done);
  }, [outgoing]);

  useLayoutEffect(() => {
    if (fresh.length === 0) return;
    const timer = window.setTimeout(() => setFresh([]), 180);
    return () => window.clearTimeout(timer);
  }, [fresh]);

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row || ghosts.length > 0 || outgoing || renamed || cleared) return;
    const moving = [...row.querySelectorAll<HTMLElement>("[data-key]")].some(
      (el) => el.style.transform !== "" && el.style.transform !== "none",
    );
    if (moving) return;
    boxes.current = readBoxes(row);
  });

  useLayoutEffect(() => {
    if (!PLAY_RENAME_COLLECT || renamePulse === 0) return;
    skipRenameMotion.current = true;
    setCleared(false);
    setGhosts([]);
    setOutgoing(null);
    setFresh([]);
    setRenamed(true);
  }, [renamePulse]);

  useLayoutEffect(() => {
    if (!PLAY_RENAME_COLLECT || !renamed) return;
    const row = rowRef.current;
    if (!row) return;
    const chips = [...row.querySelectorAll<HTMLElement>("[data-key]")];
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (chips.length === 0) {
      setRenamed(false);
      setCleared(true);
      return;
    }

    for (const el of chips) {
      el.style.transition = "none";
      el.style.transform = "translate3d(0, 0, 0) scale(1)";
      el.style.opacity = "1";
    }
    void row.offsetWidth;

    const boxes = chips.map((el) => el.getBoundingClientRect());
    const gatherX = (Math.min(...boxes.map((box) => box.left)) + Math.max(...boxes.map((box) => box.right))) / 2;
    const gatherY = (Math.min(...boxes.map((box) => box.top)) + Math.max(...boxes.map((box) => box.bottom))) / 2;
    const moves = chips.map((el, index) => {
      const box = boxes[index];
      return {
        el,
        x: gatherX - (box.left + box.width / 2),
        y: gatherY - (box.top + box.height / 2),
      };
    });

    for (const move of moves) {
      move.el.style.transition = reduce
        ? "opacity 160ms ease"
        : `transform ${GATHER_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
      move.el.style.transform = reduce
        ? "translate3d(0, 0, 0) scale(1)"
        : `translate3d(${move.x}px, ${move.y}px, 0) scale(1)`;
    }

    const fade = window.setTimeout(() => {
      for (const move of moves) {
        move.el.style.transition = reduce
          ? "opacity 160ms ease"
          : `transform ${FADE_MS}ms ease, opacity ${FADE_MS}ms ease`;
        move.el.style.transform = reduce
          ? "translate3d(0, 0, 0) scale(1)"
          : `translate3d(${move.x}px, ${move.y}px, 0) scale(0.4)`;
        move.el.style.opacity = "0";
      }
    }, reduce ? 0 : GATHER_MS);

    const done = window.setTimeout(() => {
      setRenamed(false);
      setCleared(true);
    }, reduce ? 180 : GATHER_MS + FADE_MS);

    return () => {
      window.clearTimeout(fade);
      window.clearTimeout(done);
    };
  }, [renamed, renamePulse]);

  useLayoutEffect(() => {
    if (clipSeen.current === clipKey) return;
    clipSeen.current = clipKey;
    skipRenameMotion.current = false;
    setCleared(false);
    setRenamed(false);
    setGhosts([]);
    setOutgoing(null);
    setFresh([]);
  }, [clipKey]);

  useLayoutEffect(() => {
    if (!cleared) return;
    const row = rowRef.current;
    if (row) {
      for (const el of row.querySelectorAll<HTMLElement>("[data-key]")) {
        el.style.transition = "";
        el.style.transform = "";
        el.style.opacity = "";
      }
    }
    const timer = window.setTimeout(() => {
      if (clipSeen.current !== clipKey) return;
      skipRenameMotion.current = false;
      setCleared(false);
    }, RENAME_COLLECT_MS);
    return () => window.clearTimeout(timer);
  }, [cleared, clipKey]);

  const prevRows = previous.current;
  const prevKeys = new Set(prevRows.map((row) => row.key));
  const nextKeys = new Set(current.map((row) => row.key));
  const removedNow = prevRows.filter((row) => !nextKeys.has(row.key));
  const addedNow = current.some((row) => !prevKeys.has(row.key));
  const hold = ghosts.length === 0 && outgoing === null && removedNow.length > 0 && !addedNow;
  const flow = hold ? mergeHold(prevRows, current) : current;
  const ghostKeys = new Set(ghosts.map((row) => row.key));
  const live = flow.filter((row) => !ghostKeys.has(row.key));
  const freshKeys = new Set(fresh);

  const chip = (row: Row | Ghost, mode: "live" | "ghost" | "still" = "live") => {
    const category = findCategory(setup, row.tag.category);
    const className =
      mode === "ghost"
        ? "tag-bubbles__chip tag-bubbles__chip--out"
        : mode === "live" && freshKeys.has(row.key)
          ? "tag-bubbles__chip tag-bubbles__chip--in"
          : "tag-bubbles__chip";
    const place = mode === "ghost" && "left" in row ? { left: row.left, top: row.top } : undefined;
    return (
      <span
        key={row.key}
        data-key={row.key}
        className={className}
        style={place}
      >
        <TagChip
          color={category?.color}
          selected
          onRemove={() => onRemove(row.tag.index)}
          removeLabel={`Remove ${category?.label ?? ""} ${row.tag.value}`}
        >
          {row.tag.value}
        </TagChip>
      </span>
    );
  };

  const rowClass = cleared
    ? "tag-bubbles tag-bubbles--cleared"
    : renamed
      ? "tag-bubbles tag-bubbles--renamed"
      : outgoing
        ? "tag-bubbles tag-bubbles--enter"
        : "tag-bubbles";

  return (
    <div className="tag-bubbles-slot" ref={slotRef}>
      {outgoing && outgoing.length > 0 && (
        <div className="tag-bubbles tag-bubbles--leave" aria-hidden>
          {outgoing.map((row) => chip(row, "still"))}
        </div>
      )}
      {live.length === 0 && ghosts.length === 0 ? (
        <div className="tag-bubbles">
          <p className="tag-bubbles__empty">Tags appear here as you apply them</p>
        </div>
      ) : (
        <div ref={rowRef} className={rowClass} aria-label="Tags on this clip">
          {live.map((row) => chip(row))}
          {ghosts.map((row) => chip(row, "ghost"))}
        </div>
      )}
    </div>
  );
}
