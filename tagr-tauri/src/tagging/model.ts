export type CategoryId = string;

export type SlotId = "game_tag" | CategoryId;

/** Marks the click-order section of a filename. Tags outside keep a fixed spot. */
export const BRACKET_OPEN = "bracket_open";
export const BRACKET_CLOSE = "bracket_close";
export const PERIOD_CATEGORY = "period";

export type Separator = "_" | " " | "-" | ".";

export type TagCategory = {
  id: CategoryId;
  label: string;
  color: string;
  values: string[];
  custom?: boolean;
};

export type AppliedTag = {
  category: CategoryId;
  value: string;
};

export type HotkeyBinding = {
  category: CategoryId;
  value: string;
};

/** Extra keys that run the same action as a built-in function key. */
export type AppAction = "delete" | "rename" | "play" | "filename" | "undo";

export const APP_ACTION_LABEL: Record<AppAction, string> = {
  delete: "Delete",
  rename: "Rename",
  play: "Play",
  filename: "File",
  undo: "Undo",
};

export type TagSetup = {
  gameTag: string;
  /** Color for the game tag, chosen the same way as a tag group. */
  gameTagColor: string;
  separator: Separator;
  /** Left-to-right order of the working filename; categories left out don't appear in it. */
  structure: SlotId[];
  categories: TagCategory[];
  /** Keyed by a normalized key label such as "Q", "1", or "Shift+D". */
  hotkeys: Record<string, HotkeyBinding>;
  /** Extra keys for Delete, Return, and the other main function keys. */
  appHotkeys: Record<string, AppAction>;
  /**
   * Where typed custom text is inserted. A category id means "before that slot".
   * "end" puts it after the shot ranking. Defaults to just before shot ranking.
   */
  customTextBefore: string;
};

export type TagPreset = {
  id: string;
  name: string;
  setup: TagSetup;
  /** Team presets are shared. Personal presets stay on this Mac. */
  scope?: "personal" | "team";
};

export type PresetStore = {
  activeId: string;
  /** The profile TAGR opens with. */
  defaultId: string;
  presets: TagPreset[];
};

export const GAME_TAG_LABEL = "Game tag";

/** Accent colors picked to sit alongside the purple/gold ambient glow and the periwinkle signal. */
export const CATEGORY_COLORS = [
  { value: "#7cc4ff", name: "Sky" },
  { value: "#6ee7b7", name: "Mint" },
  { value: "#f5c65d", name: "Gold" },
  { value: "#f0abfc", name: "Orchid" },
  { value: "#a5b4fc", name: "Periwinkle" },
  { value: "#fda4af", name: "Rose" },
  { value: "#5eead4", name: "Teal" },
  { value: "#fdba74", name: "Apricot" },
  { value: "#c4b5fd", name: "Lilac" },
  { value: "#bef264", name: "Lime" },
] as const;

export const CATEGORY_PALETTE = CATEGORY_COLORS.map((color) => color.value);

export function categoryColorName(color: string): string {
  if (color.toLowerCase() === "#d4d7de") return "Silver";
  return (
    CATEGORY_COLORS.find((item) => item.value.toLowerCase() === color.toLowerCase())?.name ?? "Custom"
  );
}

type BuiltIn = { id: CategoryId; label: string; color: string; sample: string[] };

const BUILT_IN: BuiltIn[] = [
  { id: "period", label: "Period", color: "#7cc4ff", sample: ["PRE", "1H", "2H", "HALF", "OT"] },
  { id: "player", label: "Player", color: "#6ee7b7", sample: ["03 WEST", "11 JAMES", "23 BRYANT"] },
  {
    id: "action",
    label: "Action",
    color: "#f5c65d",
    sample: ["DUNK", "LAYUP", "JUMPER", "3PTR", "ASSIST", "STEAL", "BLOCK", "RBND"],
  },
  { id: "shot_ranking", label: "Shot ranking", color: "#f0abfc", sample: ["1", "2", "3", "$$"] },
  {
    id: "descriptors",
    label: "Descriptors",
    color: "#a5b4fc",
    sample: ["TRANSITION", "AND1", "CELEBRATION", "BENCH"],
  },
  { id: "misc", label: "Miscellaneous", color: "#fda4af", sample: ["HUDDLE", "CROWD", "WARMUP"] },
];

const BUILT_IN_IDS = BUILT_IN.map((c) => c.id);

/** Game tag, period, and shot ranking stay fixed. The other groups sit inside the bracket. */
function defaultStructure(): SlotId[] {
  const fixed = new Set<string>(["game_tag", PERIOD_CATEGORY, "shot_ranking"]);
  const pre: SlotId[] = ["game_tag", PERIOD_CATEGORY];
  const mid = BUILT_IN_IDS.filter((id) => !fixed.has(id) && id !== "shot_ranking");
  return [...pre, BRACKET_OPEN, ...mid, BRACKET_CLOSE, "shot_ranking"];
}

/** Puts a new group inside the bracket, where click order applies. */
function insertInBracket(structure: SlotId[], id: SlotId): SlotId[] {
  const close = structure.indexOf(BRACKET_CLOSE);
  if (close < 0) return [...structure, id];
  return [...structure.slice(0, close), id, ...structure.slice(close)];
}

/** Keeps one open bracket in front of one close bracket, wrapping the flexible groups. */
export function withBracket(structure: string[]): string[] {
  const open = structure.indexOf(BRACKET_OPEN);
  const close = structure.indexOf(BRACKET_CLOSE);
  if (open >= 0 && close > open) {
    return structure.filter((slot, index) => {
      if (slot === BRACKET_OPEN) return index === open;
      if (slot === BRACKET_CLOSE) return index === close;
      return true;
    });
  }
  const slots = structure.filter((slot) => slot !== BRACKET_OPEN && slot !== BRACKET_CLOSE);
  const ranking = slots.filter((slot) => slot === "shot_ranking");
  const body = slots.filter((slot) => slot !== "shot_ranking");
  const fixed = new Set<string>(["game_tag", PERIOD_CATEGORY]);
  let start = 0;
  while (start < body.length && fixed.has(body[start])) start += 1;
  let end = body.length;
  while (end > start && fixed.has(body[end - 1])) end -= 1;
  return [
    ...body.slice(0, start),
    BRACKET_OPEN,
    ...body.slice(start, end),
    BRACKET_CLOSE,
    ...body.slice(end),
    ...ranking,
  ];
}

function builtInCategories(withSamples: boolean): TagCategory[] {
  return BUILT_IN.map(({ id, label, color, sample }) => ({
    id,
    label,
    color,
    values: withSamples ? [...sample] : [],
  }));
}

export const DEFAULT_SETUP: TagSetup = {
  gameTag: "2627MBBvsMSU",
  gameTagColor: "#d4d7de",
  separator: "_",
  structure: defaultStructure(),
  categories: builtInCategories(true),
  hotkeys: {},
  appHotkeys: {},
  customTextBefore: "shot_ranking",
};

export const BLANK_SETUP: TagSetup = {
  gameTag: "",
  gameTagColor: "#d4d7de",
  separator: "_",
  structure: defaultStructure(),
  categories: builtInCategories(false),
  hotkeys: {},
  appHotkeys: {},
  customTextBefore: "shot_ranking",
};

const PRESETS_KEY = "tagr.tagPresets";
const LEGACY_SETUP_KEY = "tagr.tagSetup";

export function cloneSetup(setup: TagSetup): TagSetup {
  return structuredClone(setup);
}

export function newPresetId(): string {
  return crypto.randomUUID();
}

export function slotLabel(setup: TagSetup, slot: SlotId): string {
  if (slot === "game_tag") return GAME_TAG_LABEL;
  return findCategory(setup, slot)?.label ?? slot;
}

export function findCategory(setup: TagSetup, id: CategoryId): TagCategory | undefined {
  return setup.categories.find((c) => c.id === id);
}

/** Categories in filename order first, then any left out of the filename. */
export function orderedCategories(setup: TagSetup): TagCategory[] {
  const inFilename = setup.structure
    .map((slot) => findCategory(setup, slot))
    .filter((c): c is TagCategory => Boolean(c));
  const rest = setup.categories.filter((c) => !setup.structure.includes(c.id));
  return [...inFilename, ...rest];
}

export function hasGameTag(setup: TagSetup): boolean {
  return setup.structure.includes("game_tag");
}

export function setGameTagEnabled(setup: TagSetup, enabled: boolean): TagSetup {
  const without = setup.structure.filter((slot) => slot !== "game_tag");
  return { ...setup, structure: enabled ? ["game_tag", ...without] : without };
}

export function nextCategoryColor(setup: TagSetup): string {
  const used = new Set(setup.categories.map((c) => c.color));
  return (
    CATEGORY_PALETTE.find((color) => !used.has(color)) ??
    CATEGORY_PALETTE[setup.categories.length % CATEGORY_PALETTE.length]
  );
}

export function addCategory(setup: TagSetup, label: string): TagSetup {
  const category: TagCategory = {
    id: `custom_${crypto.randomUUID().slice(0, 8)}`,
    label,
    color: nextCategoryColor(setup),
    values: [],
    custom: true,
  };
  return {
    ...setup,
    categories: [...setup.categories, category],
    structure: insertInBracket(setup.structure, category.id),
  };
}

export function updateCategory(
  setup: TagSetup,
  id: CategoryId,
  patch: Partial<Omit<TagCategory, "id">>,
): TagSetup {
  return pruneHotkeys({
    ...setup,
    categories: setup.categories.map((c) => (c.id === id ? { ...c, ...patch } : c)),
  });
}

export function removeCategory(setup: TagSetup, id: CategoryId): TagSetup {
  return pruneHotkeys({
    ...setup,
    categories: setup.categories.filter((c) => c.id !== id),
    structure: setup.structure.filter((slot) => slot !== id),
  });
}

/** Drops bindings whose tag no longer exists. */
export function pruneHotkeys(setup: TagSetup): TagSetup {
  const hotkeys: Record<string, HotkeyBinding> = {};
  for (const [key, binding] of Object.entries(setup.hotkeys)) {
    if (findCategory(setup, binding.category)?.values.includes(binding.value)) {
      hotkeys[key] = binding;
    }
  }
  return { ...setup, hotkeys };
}

export function hotkeyFor(
  setup: TagSetup,
  category: CategoryId,
  value: string,
): string | undefined {
  return Object.entries(setup.hotkeys).find(
    ([, b]) => b.category === category && b.value === value,
  )?.[0];
}

export function bindHotkey(setup: TagSetup, key: string, binding: HotkeyBinding | null): TagSetup {
  const hotkeys = Object.fromEntries(
    Object.entries(setup.hotkeys).filter(
      ([k, b]) =>
        k !== key && !(binding && b.category === binding.category && b.value === binding.value),
    ),
  );
  if (binding) hotkeys[key] = binding;
  const appHotkeys = { ...(setup.appHotkeys ?? {}) };
  if (binding) delete appHotkeys[key];
  return { ...setup, hotkeys, appHotkeys };
}

export function bindAppHotkey(setup: TagSetup, key: string, action: AppAction | null): TagSetup {
  const appHotkeys = { ...(setup.appHotkeys ?? {}) };
  const hotkeys = { ...setup.hotkeys };
  if (action) {
    delete hotkeys[key];
    appHotkeys[key] = action;
  } else {
    delete appHotkeys[key];
  }
  return { ...setup, hotkeys, appHotkeys };
}

type LegacySetup = Partial<TagSetup> & { values?: Record<string, unknown> };

function cleanValues(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map((v) => String(v).trim()).filter(Boolean))];
}

export function normalizeSetup(raw: LegacySetup): TagSetup {
  let categories: TagCategory[];
  let structure = Array.isArray(raw.structure) ? raw.structure.map(String) : [];
  const legacy = !Array.isArray(raw.categories);

  if (!legacy && Array.isArray(raw.categories)) {
    categories = raw.categories
      .filter((c) => c && typeof c.id === "string")
      .map((c, index) => ({
        id: c.id,
        label: String(c.label || c.id),
        color:
          typeof c.color === "string" ? c.color : CATEGORY_PALETTE[index % CATEGORY_PALETTE.length],
        values: cleanValues(c.values),
        ...(c.custom ? { custom: true } : {}),
      }));
  } else {
    // Presets saved before categories became editable only stored values for the original four.
    categories = builtInCategories(false).map((c) => {
      const legacy = raw.values?.[c.id];
      return legacy === undefined ? c : { ...c, values: cleanValues(legacy) };
    });
    for (const id of BUILT_IN_IDS) {
      if (!structure.includes(id)) structure.push(id);
    }
  }

  const known = new Set(categories.map((c) => c.id));
  structure = structure.filter(
    (slot) =>
      slot === "game_tag" || slot === BRACKET_OPEN || slot === BRACKET_CLOSE || known.has(slot),
  );
  if (legacy && !structure.includes("game_tag")) structure.unshift("game_tag");
  structure = withBracket(structure);

  const hotkeys: Record<string, HotkeyBinding> = {};
  for (const [key, b] of Object.entries(raw.hotkeys ?? {})) {
    if (b && typeof b.category === "string" && typeof b.value === "string") hotkeys[key] = b;
  }

  const separator = raw.separator;
  const place = raw.customTextBefore;
  const customTextBefore =
    place === "end" ||
    place === "game_tag" ||
    place === "shot_ranking" ||
    (typeof place === "string" && known.has(place))
      ? place
      : "shot_ranking";
  const appHotkeys: Record<string, AppAction> = {};
  const actions = new Set<AppAction>(["delete", "rename", "play", "filename", "undo"]);
  for (const [key, action] of Object.entries(raw.appHotkeys ?? {})) {
    if (typeof action === "string" && actions.has(action as AppAction) && !hotkeys[key]) {
      appHotkeys[key] = action as AppAction;
    }
  }

  return pruneHotkeys({
    gameTag: String(raw.gameTag ?? DEFAULT_SETUP.gameTag),
    gameTagColor:
      typeof raw.gameTagColor === "string" && raw.gameTagColor
        ? raw.gameTagColor
        : DEFAULT_SETUP.gameTagColor,
    separator:
      separator === " " || separator === "-" || separator === "." || separator === "_"
        ? separator
        : "_",
    structure,
    categories,
    hotkeys,
    appHotkeys,
    customTextBefore,
  });
}

export function loadPresetStore(): PresetStore {
  try {
    const raw = localStorage.getItem(PRESETS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PresetStore>;
      const presets = (parsed.presets ?? [])
        .filter((p) => p && typeof p.id === "string")
        .map((p) => ({
          id: p.id,
          name: presetTitle(String(p.name || "Untitled preset")),
          setup: normalizeSetup(p.setup ?? {}),
          scope: "personal" as const,
        }));
      if (presets.length > 0) {
        const activeId = presets.some((p) => p.id === parsed.activeId)
          ? String(parsed.activeId)
          : presets[0].id;
        const defaultId = presets.some((p) => p.id === parsed.defaultId)
          ? String(parsed.defaultId)
          : activeId;
        return { activeId, defaultId, presets };
      }
    }
  } catch {
    // fall through to a fresh store
  }

  let setup = cloneSetup(DEFAULT_SETUP);
  try {
    const legacy = localStorage.getItem(LEGACY_SETUP_KEY);
    if (legacy) setup = normalizeSetup(JSON.parse(legacy) as LegacySetup);
  } catch {
    // keep defaults
  }
  const preset: TagPreset = { id: newPresetId(), name: "Basketball", setup };
  return { activeId: preset.id, defaultId: preset.id, presets: [preset] };
}

export function savePresetStore(store: PresetStore) {
  const presets = store.presets.filter((preset) => preset.scope !== "team");
  const activeId = presets.some((preset) => preset.id === store.activeId)
    ? store.activeId
    : (presets[0]?.id ?? store.activeId);
  const defaultId = presets.some((preset) => preset.id === store.defaultId)
    ? store.defaultId
    : activeId;
  localStorage.setItem(PRESETS_KEY, JSON.stringify({ activeId, defaultId, presets }));
}

/** The built-in basketball preset is named Basketball, without a "Default" prefix. */
function presetTitle(name: string): string {
  const trimmed = name.trim();
  if (/^default(?:\s+basketball)?$/i.test(trimmed)) return "Basketball";
  return trimmed || "Untitled preset";
}

export function uniquePresetName(presets: TagPreset[], base: string): string {
  const names = new Set(presets.map((p) => p.name));
  if (!names.has(base)) return base;
  let n = 2;
  while (names.has(`${base} ${n}`)) n += 1;
  return `${base} ${n}`;
}

/** Period keeps one tag. Every other group can hold more than one. */
export function applyTag(list: AppliedTag[], category: CategoryId, value: string): AppliedTag[] {
  if (category === PERIOD_CATEGORY) {
    const without = list.filter((tag) => tag.category !== category);
    const active = list.find((tag) => tag.category === category);
    if (active?.value === value) return without;
    return [...without, { category, value }];
  }
  const last = list[list.length - 1];
  if (last?.category === category && last.value === value) return list.slice(0, -1);
  return [...list, { category, value }];
}

export function reorderValues(values: string[], from: string, to: string): string[] {
  if (from === to) return values;
  const next = values.filter((value) => value !== from);
  const index = next.indexOf(to);
  if (index < 0) return values;
  next.splice(index, 0, from);
  return next;
}

export function removeTag(list: AppliedTag[], category: CategoryId): AppliedTag[] {
  return list.filter((tag) => tag.category !== category);
}

export function removeTagAt(list: AppliedTag[], index: number): AppliedTag[] {
  return list.filter((_, i) => i !== index);
}

type FilenameRegion =
  | { kind: "slot"; slot: SlotId }
  | { kind: "bracket"; slots: SlotId[] };

export function filenameRegions(structure: readonly string[]): FilenameRegion[] {
  const regions: FilenameRegion[] = [];
  let inside: SlotId[] | null = null;
  for (const slot of structure) {
    if (slot === BRACKET_OPEN) {
      inside = [];
      continue;
    }
    if (slot === BRACKET_CLOSE) {
      regions.push({ kind: "bracket", slots: inside ?? [] });
      inside = null;
      continue;
    }
    if (inside) inside.push(slot);
    else regions.push({ kind: "slot", slot });
  }
  if (inside) regions.push({ kind: "bracket", slots: inside });
  return regions;
}

/** Tags in filename order. Bracket tags stay in the order they were clicked. */
export function orderedTags(
  setup: TagSetup,
  applied: AppliedTag[],
): (AppliedTag & { index: number })[] {
  const result: (AppliedTag & { index: number })[] = [];
  const used = new Set<number>();
  const take = (category: CategoryId) => {
    applied.forEach((tag, index) => {
      if (tag.category === category && !used.has(index)) {
        result.push({ ...tag, index });
        used.add(index);
      }
    });
  };
  for (const region of filenameRegions(setup.structure)) {
    if (region.kind === "slot") {
      if (region.slot !== "game_tag") take(region.slot);
    } else {
      const allowed = new Set(region.slots);
      applied.forEach((tag, index) => {
        if (allowed.has(tag.category) && !used.has(index)) {
          result.push({ ...tag, index });
          used.add(index);
        }
      });
    }
  }
  applied.forEach((tag, index) => {
    if (!used.has(index)) result.push({ ...tag, index });
  });
  return result;
}

export function clipExtension(name: string | undefined): string {
  if (!name) return ".mp4";
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot) : ".mp4";
}

/** Shot ranking stays in its own slot. Custom text is inserted in front of a chosen slot. */
export const RANKING_CATEGORY = "shot_ranking";
export const CUSTOM_TEXT_END = "end";

export function rankingValue(tags: AppliedTag[]): string {
  return tags.find((tag) => tag.category === RANKING_CATEGORY)?.value.trim() ?? "";
}

function slotParts(setup: TagSetup, applied: AppliedTag[], slot: SlotId): string[] {
  if (slot === "game_tag") {
    const game = setup.gameTag.trim();
    return game ? [game] : [];
  }
  if (slot === BRACKET_OPEN || slot === BRACKET_CLOSE) return [];
  return applied
    .filter((tag) => tag.category === slot && tag.value.trim())
    .map((tag) => tag.value.trim());
}

type NameNode = { slot: string; text: string | null };

/** Fixed slots keep their place. Bracket tags are emitted in click order. */
function filenameNodes(setup: TagSetup, applied: AppliedTag[]): NameNode[] {
  const nodes: NameNode[] = [];
  for (const region of filenameRegions(setup.structure)) {
    if (region.kind === "slot") {
      const parts = slotParts(setup, applied, region.slot);
      if (parts.length === 0) nodes.push({ slot: region.slot, text: null });
      else for (const text of parts) nodes.push({ slot: region.slot, text });
      continue;
    }
    const allowed = new Set<string>(region.slots);
    const tags = applied.filter((tag) => allowed.has(tag.category) && tag.value.trim());
    if (tags.length === 0) {
      for (const slot of region.slots) nodes.push({ slot, text: null });
    } else {
      for (const tag of tags) nodes.push({ slot: tag.category, text: tag.value.trim() });
    }
  }
  return nodes;
}

function customInsertAt(nodes: NameNode[], setup: TagSetup): number {
  const place = setup.customTextBefore || RANKING_CATEGORY;
  if (place === CUSTOM_TEXT_END) return nodes.length;
  const found = nodes.findIndex((node) => node.slot === place);
  if (found >= 0) return found;
  for (const region of filenameRegions(setup.structure)) {
    if (region.kind === "bracket" && region.slots.includes(place)) {
      let last = -1;
      nodes.forEach((node, index) => {
        if (region.slots.includes(node.slot)) last = index;
      });
      if (last >= 0) return last + 1;
    }
  }
  return nodes.length;
}

/** Pieces of the name before the custom text, and the pieces after it. */
function splitAroundCustom(
  setup: TagSetup,
  applied: AppliedTag[],
): { prefix: string[]; suffix: string[] } {
  const nodes = filenameNodes(setup, applied);
  const index = customInsertAt(nodes, setup);
  const text = (node: NameNode) => node.text;
  return {
    prefix: nodes.slice(0, index).map(text).filter((part): part is string => Boolean(part)),
    suffix: nodes.slice(index).map(text).filter((part): part is string => Boolean(part)),
  };
}

function joinParts(parts: string[], separator: string): string {
  return parts.filter(Boolean).join(separator);
}

/** Generated name with custom text left out. */
export function baseWorkingFilename(setup: TagSetup, applied: AppliedTag[]): string {
  return composeFilename(setup, applied, "");
}

/**
 * Text the user added, sitting where `customTextBefore` says it should.
 * Null means the name was rewritten by hand and no longer matches the tags.
 */
export function customTextOf(shown: string, setup: TagSetup, applied: AppliedTag[]): string | null {
  const sep = setup.separator;
  const { prefix, suffix } = splitAroundCustom(setup, applied);
  const pre = joinParts(prefix, sep);
  const post = joinParts(suffix, sep);
  let body = shown;
  if (pre) {
    if (body === pre) return post ? null : "";
    if (!body.startsWith(`${pre}${sep}`)) return null;
    body = body.slice(pre.length + sep.length);
  }
  if (post) {
    if (body === post) return "";
    if (!body.endsWith(`${sep}${post}`)) return null;
    body = body.slice(0, body.length - post.length - sep.length);
  }
  return body;
}

export function composeFilename(setup: TagSetup, applied: AppliedTag[], custom: string): string {
  const sep = setup.separator;
  const { prefix, suffix } = splitAroundCustom(setup, applied);
  // Keep spaces the user is still typing. Trailing space is trimmed only when the name is saved.
  const mid = custom;
  const extra = mid.startsWith(sep) ? mid.slice(sep.length) : mid;
  const parts = [...prefix];
  if (extra) parts.push(extra);
  parts.push(...suffix);
  return parts.join(sep) || "untitled";
}

/** Where Tab should drop the caret: at the end of the custom text, or in the empty slot. */
export function customCaret(shown: string, setup: TagSetup, applied: AppliedTag[]): number {
  const sep = setup.separator;
  const { prefix } = splitAroundCustom(setup, applied);
  const pre = joinParts(prefix, sep);
  const custom = customTextOf(shown, setup, applied);
  if (custom === null) return shown.length;
  if (!pre) return custom.length;
  // Sit on the separator before the rest of the name, so the first character starts a new segment.
  if (!custom) return pre.length;
  return pre.length + sep.length + custom.length;
}

/**
 * Keeps a typed name in the custom-text slot. Text entered against the previous
 * segment is split into its own segment. A name that no longer matches the tags
 * is left as typed.
 */
function looseCustom(shown: string, pre: string, post: string, sep: string): string | null {
  if (pre && post && shown.startsWith(pre) && shown.endsWith(`${sep}${post}`)) {
    return shown.slice(pre.length, shown.length - post.length - sep.length);
  }
  if (pre && post && shown.startsWith(`${pre}${sep}`) && shown.endsWith(post)) {
    return shown.slice(pre.length + sep.length, shown.length - post.length);
  }
  if (pre && post && shown.startsWith(pre) && shown.endsWith(post) && shown.length > pre.length + post.length) {
    return shown.slice(pre.length, shown.length - post.length);
  }
  if (pre && !post && shown.startsWith(pre)) return shown.slice(pre.length);
  if (!pre && post && shown.endsWith(`${sep}${post}`)) {
    return shown.slice(0, shown.length - post.length - sep.length);
  }
  if (!pre && post && shown.endsWith(post)) return shown.slice(0, shown.length - post.length);
  return null;
}

function cleanCustom(mid: string, sep: string): string {
  let text = mid;
  if (text.startsWith(sep)) text = text.slice(sep.length);
  if (text.endsWith(sep)) text = text.slice(0, -sep.length);
  return text;
}

/** Puts typed custom text in its own segment, with a separator before it. */
export function normalizeTypedStem(shown: string, setup: TagSetup, applied: AppliedTag[]): string {
  const parsed = customTextOf(shown, setup, applied);
  if (parsed !== null) return composeFilename(setup, applied, parsed);
  const sep = setup.separator;
  const { prefix, suffix } = splitAroundCustom(setup, applied);
  const pre = joinParts(prefix, sep);
  const post = joinParts(suffix, sep);
  const mid = looseCustom(shown, pre, post, sep);
  if (mid === null) return shown;
  return composeFilename(setup, applied, cleanCustom(mid, sep));
}

/**
 * Drops a trailing collision number (`_1`, `_2`, …) so the working filename
 * starts without it. A lone numeric tag, such as a shot ranking, stays unless
 * another clip shows the number is only there to keep two names apart.
 * The number is added back later, at rename time, only if the name collides.
 */
export function displayStem(
  stem: string,
  separator: string,
  stems: string[],
  keptValues: ReadonlySet<string> = new Set(),
): string {
  if (!separator) return stem;
  const escaped = separator.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`^(.*)${escaped}(\\d+)$`);
  let current = stem;
  for (let step = 0; step < 4; step += 1) {
    const match = pattern.exec(current);
    if (!match) return current;
    const n = Number(match[2]);
    if (!Number.isInteger(n) || n < 1) return current;
    const prefix = match[1];
    if (!prefix) return current;
    const token = match[2];
    const related = stems.some((other) => {
      if (other === current) return false;
      if (other === prefix) return true;
      if (!other.startsWith(`${prefix}${separator}`)) return false;
      return /^\d+$/.test(other.slice(prefix.length + separator.length));
    });
    if (keptValues.has(token) && !related) return current;
    current = prefix;
  }
  return current;
}

/** Numeric tag values that should stay on a name unless they are a collision suffix. */
export function numericTagValues(setup: TagSetup): Set<string> {
  const values = new Set<string>();
  for (const category of setup.categories) {
    for (const value of category.values) {
      const token = value.trim();
      if (/^\d+$/.test(token)) values.add(token);
    }
  }
  return values;
}

/** Stem shown for editing: collision numbers already removed. */
export function editingStem(setup: TagSetup, stem: string, stems: string[]): string {
  return displayStem(stem, setup.separator, stems, numericTagValues(setup));
}

export function buildWorkingFilename(
  setup: TagSetup,
  applied: AppliedTag[],
  extension: string,
): string {
  return `${composeFilename(setup, applied, "")}${extension}`;
}

/**
 * The filename after a tag change. Custom text stays in its slot.
 * A name rewritten by hand is kept as typed.
 */
export function filenameAfterTagChange(
  setup: TagSetup,
  oldTags: AppliedTag[],
  newTags: AppliedTag[],
  typed: string | undefined,
): string | undefined {
  if (typed === undefined) return undefined;
  const normalized = normalizeTypedStem(typed, setup, oldTags);
  const custom = customTextOf(normalized, setup, oldTags);
  const next = custom === null ? typed : composeFilename(setup, newTags, custom);
  return next === buildWorkingFilename(setup, newTags, "") ? undefined : next;
}

export type ExampleFilenamePart = {
  text: string;
  slot: SlotId | "custom" | null;
  color?: string;
};

/** Sample pieces of the example filename, in the same order the name is built. */
export function exampleFilenameParts(setup: TagSetup): ExampleFilenamePart[] {
  const applied: AppliedTag[] = [];
  for (const slot of setup.structure) {
    if (slot === "game_tag" || slot === BRACKET_OPEN || slot === BRACKET_CLOSE) continue;
    const value = findCategory(setup, slot)?.values[0];
    if (value) applied.push({ category: slot, value });
  }
  const nodes = filenameNodes(setup, applied);
  const index = customInsertAt(nodes, setup);
  const parts: ExampleFilenamePart[] = [];
  const pushNode = (node: NameNode) => {
    if (!node.text) return;
    parts.push({
      text: node.text,
      slot: node.slot,
      color: node.slot === "game_tag" ? setup.gameTagColor : findCategory(setup, node.slot)?.color,
    });
  };
  for (const node of nodes.slice(0, index)) pushNode(node);
  parts.push({ text: "NOTE", slot: "custom" });
  for (const node of nodes.slice(index)) pushNode(node);
  return parts;
}

export function exampleFilename(setup: TagSetup): string {
  const body = exampleFilenameParts(setup)
    .map((part) => part.text)
    .join(setup.separator);
  return `${body || "untitled"}.mp4`;
}

type ValueHit = { category: CategoryId; value: string; consumed: number };

function matchValue(
  tokens: string[],
  start: number,
  setup: TagSetup,
  allowed: Set<string>,
): ValueHit | null {
  const sep = setup.separator;
  let best: ValueHit | null = null;
  const max = Math.min(tokens.length, start + 4);
  for (let end = start + 1; end <= max; end += 1) {
    const value = tokens.slice(start, end).join(sep);
    for (const category of setup.categories) {
      if (!allowed.has(category.id) || !category.values.includes(value)) continue;
      best = { category: category.id, value, consumed: end - start };
    }
  }
  return best;
}

function matchValueEnding(
  tokens: string[],
  from: number,
  end: number,
  setup: TagSetup,
  allowed: Set<string>,
): ValueHit | null {
  const sep = setup.separator;
  let best: ValueHit | null = null;
  for (let start = end - 1; start >= from && end - start <= 4; start -= 1) {
    const value = tokens.slice(start, end).join(sep);
    for (const category of setup.categories) {
      if (!allowed.has(category.id) || !category.values.includes(value)) continue;
      best = { category: category.id, value, consumed: end - start };
    }
  }
  return best;
}

function consumeGameTag(tokens: string[], index: number, setup: TagSetup): number {
  const game = setup.gameTag.trim();
  if (!game) return index;
  const parts = game.split(setup.separator).filter(Boolean);
  if (parts.length === 0) return index;
  const slice = tokens.slice(index, index + parts.length);
  return slice.join(setup.separator) === game ? index + parts.length : index;
}

/**
 * Reads tags back out of a clip name. Fixed slots stay in their spots, and tags
 * inside the bracket come back in the order they appear in the name.
 */
export function tagsFromStem(setup: TagSetup, stem: string): { tags: AppliedTag[]; custom: string } {
  const tokens = stem.split(setup.separator).filter(Boolean);
  const regions = filenameRegions(setup.structure);
  const bracketAt = regions.findIndex((region) => region.kind === "bracket");
  const pre = regions.slice(0, Math.max(bracketAt, 0)).flatMap((region) =>
    region.kind === "slot" ? [region.slot] : [],
  );
  const inside = bracketAt >= 0 && regions[bracketAt].kind === "bracket" ? regions[bracketAt].slots : [];
  const post = regions.slice(bracketAt + 1).flatMap((region) => (region.kind === "slot" ? [region.slot] : []));

  const tags: AppliedTag[] = [];
  let index = 0;
  for (const slot of pre) {
    if (slot === "game_tag") {
      index = consumeGameTag(tokens, index, setup);
      continue;
    }
    const allowed = new Set([slot]);
    while (index < tokens.length) {
      const hit = matchValue(tokens, index, setup, allowed);
      if (!hit) break;
      tags.push({ category: hit.category, value: hit.value });
      index += hit.consumed;
      if (slot === PERIOD_CATEGORY) break;
    }
  }

  const suffix: AppliedTag[][] = post.map(() => []);
  let end = tokens.length;
  for (let slotIndex = post.length - 1; slotIndex >= 0; slotIndex -= 1) {
    const slot = post[slotIndex];
    const allowed = new Set([slot]);
    const found: AppliedTag[] = [];
    while (end > index) {
      const hit = matchValueEnding(tokens, index, end, setup, allowed);
      if (!hit) break;
      found.unshift({ category: hit.category, value: hit.value });
      end -= hit.consumed;
      if (slot === PERIOD_CATEGORY) break;
    }
    suffix[slotIndex] = found;
  }

  const middle = tokens.slice(index, end);
  const allowed = new Set(inside);
  const custom: string[] = [];
  let cursor = 0;
  while (cursor < middle.length) {
    const hit = matchValue(middle, cursor, setup, allowed);
    if (hit) {
      tags.push({ category: hit.category, value: hit.value });
      cursor += hit.consumed;
    } else {
      custom.push(middle[cursor]);
      cursor += 1;
    }
  }
  for (const group of suffix) tags.push(...group);
  return { tags, custom: custom.join(setup.separator) };
}

export function separatorGlyph(separator: Separator): string {
  return separator === " " ? "␣" : separator;
}
