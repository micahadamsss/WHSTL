import type { ClipFile } from "../types/clip";
import { composeFilename, type AppliedTag, type TagSetup } from "../tagging/model";

export type BinView = "list" | "gallery";
export type BinSort = "none" | "name" | "created" | "tags";

export type BinEntry = { clip: ClipFile; index: number };

/** Numeric chunks compare as numbers, so 2 comes before 10 and 20. */
export function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

export function orderClips(
  clips: ClipFile[],
  sort: BinSort,
  tagsByClip: Record<string, AppliedTag[]>,
  setup: TagSetup,
): BinEntry[] {
  const entries = clips.map((clip, index) => ({ clip, index }));
  if (sort === "none") return entries;
  return entries.sort((a, b) => {
    if (sort === "created") {
      const delta = (a.clip.createdMs ?? 0) - (b.clip.createdMs ?? 0);
      return delta || naturalCompare(a.clip.name, b.clip.name);
    }
    const label = (entry: BinEntry) => {
      if (sort !== "tags") return entry.clip.name;
      const tags = tagsByClip[entry.clip.path] ?? [];
      return tags.length > 0 ? composeFilename(setup, tags, "") : entry.clip.name;
    };
    return naturalCompare(label(a), label(b));
  });
}
