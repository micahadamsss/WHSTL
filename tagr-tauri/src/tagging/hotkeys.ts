const CODE_LABEL: Record<string, string> = {
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
};

export type KeyCap =
  | { kind: "key"; base: string; width?: number }
  | { kind: "mod"; mod: Modifier; width: number; side: "left" | "right" }
  | { kind: "blank"; label: string; width: number; action?: string };

/** Built-in shortcuts. These are not assignable to tags. */
export const APP_SHORTCUTS: { keys: string; action: string }[] = [
  { keys: "⌘Z", action: "Undo" },
  { keys: "⌫", action: "Delete clip" },
  { keys: "↵", action: "Rename and next" },
  { keys: "Space", action: "Play, pause, or restart" },
  { keys: "Tab", action: "Working filename" },
  { keys: "↑ ↓", action: "Previous or next clip" },
  { keys: "Esc", action: "Cancel delete" },
];

const keys = (bases: string) => [...bases].map((base): KeyCap => ({ kind: "key", base }));

/** Mac layout; widths are in key units so every row spans the same 14.5 units. */
export const KEYBOARD_LAYOUT: KeyCap[][] = [
  [...keys("`1234567890-="), { kind: "blank", label: "delete", width: 1.5, action: "Delete" }],
  [{ kind: "blank", label: "tab", width: 1.5, action: "File" }, ...keys("QWERTYUIOP[]\\")],
  [
    { kind: "blank", label: "caps", width: 1.75 },
    ...keys("ASDFGHJKL;'"),
    { kind: "blank", label: "return", width: 1.75, action: "Rename" },
  ],
  [
    { kind: "mod", mod: "Shift", width: 2.25, side: "left" },
    ...keys("ZXCVBNM,./"),
    { kind: "mod", mod: "Shift", width: 2.25, side: "right" },
  ],
  [
    { kind: "mod", mod: "Ctrl", width: 1.25, side: "left" },
    { kind: "mod", mod: "Alt", width: 1.25, side: "left" },
    { kind: "mod", mod: "Cmd", width: 1.5, side: "left" },
    { kind: "blank", label: "space", width: 6.5, action: "Play" },
    { kind: "mod", mod: "Cmd", width: 1.5, side: "right" },
    { kind: "mod", mod: "Alt", width: 1.25, side: "right" },
    { kind: "mod", mod: "Ctrl", width: 1.25, side: "right" },
  ],
];

export const KEYBOARD_BASES = new Set(
  KEYBOARD_LAYOUT.flat().flatMap((cap) => (cap.kind === "key" ? [cap.base] : [])),
);

function baseLabel(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return `Num ${code.slice(6)}`;
  if (/^F([1-9]|1[0-2])$/.test(code)) return code;
  return CODE_LABEL[code] ?? null;
}

export type Modifier = "Ctrl" | "Alt" | "Shift" | "Cmd";

/** Canonical order used in stored labels, matching how macOS menus list modifiers. */
export const MODIFIERS: Modifier[] = ["Ctrl", "Alt", "Shift", "Cmd"];

export const MODIFIER_SYMBOL: Record<Modifier, string> = {
  Ctrl: "⌃",
  Alt: "⌥",
  Shift: "⇧",
  Cmd: "⌘",
};

export const MODIFIER_NAME: Record<Modifier, string> = {
  Ctrl: "Control",
  Alt: "Option",
  Shift: "Shift",
  Cmd: "Command",
};

/** ⌘ combos macOS or the app menu already own. */
const RESERVED_WITH_CMD = new Set(["Q", "W", "H", "M", "A", "C", "V", "X", "Z", ","]);

export function composeHotkey(mods: Iterable<Modifier>, base: string): string {
  const held = new Set(mods);
  return [...MODIFIERS.filter((m) => held.has(m)), base].join("+");
}

export function splitHotkey(label: string): { mods: Modifier[]; base: string } {
  const parts = label.split("+");
  // "+" can't be a base key (Equal is labelled "="), so the last part is always the key.
  const base = parts.pop() ?? "";
  return { mods: parts.filter((p): p is Modifier => MODIFIERS.includes(p as Modifier)), base };
}

/** "Shift+Alt+D" → "⌥⇧D". */
export function displayHotkey(label: string): string {
  const { mods, base } = splitHotkey(label);
  return `${mods.map((m) => MODIFIER_SYMBOL[m]).join("")}${base}`;
}

export function isBindable(mods: Iterable<Modifier>, base: string): boolean {
  return !(new Set(mods).has("Cmd") && RESERVED_WITH_CMD.has(base));
}

export function heldModifiers(event: KeyboardEvent | MouseEvent): Modifier[] {
  return MODIFIERS.filter(
    (m) =>
      (m === "Ctrl" && event.ctrlKey) ||
      (m === "Alt" && event.altKey) ||
      (m === "Shift" && event.shiftKey) ||
      (m === "Cmd" && event.metaKey),
  );
}

/**
 * Physical-key label so Shift+1 reads "Shift+1" rather than "!". Returns null for keys that
 * can't be bound: modifiers alone, Enter/Tab/arrows, and ⌘ combos the system already uses.
 */
export function hotkeyLabel(event: KeyboardEvent): string | null {
  const base = baseLabel(event.code);
  if (!base) return null;
  const mods = heldModifiers(event);
  if (!isBindable(mods, base)) return null;
  return composeHotkey(mods, base);
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLInputElement && target.type !== "range" && target.type !== "button")
  );
}
