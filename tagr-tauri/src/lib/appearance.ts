import { useEffect, useState } from "react";

export const APPEARANCE_KEY = "tagr.appearance";
export const APPEARANCE_MODE_KEY = "tagr.appearanceMode";

export type ThemeId = "ice-purple" | "ice-blue" | "rose" | "dusk" | "field" | "graphite";
export type ColorScheme = "dark" | "light";

export type AppearanceTheme = {
  id: ThemeId;
  label: string;
  note: string;
  previewDark: string;
  previewLight: string;
  radixAccent: "violet" | "sky" | "crimson" | "orange" | "green" | "gray";
};

export const THEMES: AppearanceTheme[] = [
  {
    id: "ice-purple",
    label: "Ice Purple",
    note: "Frosted violet glass",
    previewDark: "linear-gradient(145deg, #c9b6ff 0%, #6d56b8 48%, #24183f 100%)",
    previewLight: "linear-gradient(145deg, #f4f5f7 0%, #e4e0ef 52%, #8d74d6 100%)",
    radixAccent: "violet",
  },
  {
    id: "ice-blue",
    label: "Ice Blue",
    note: "Frosted blue glass",
    previewDark: "linear-gradient(145deg, #9fd4ff 0%, #3d8ec4 48%, #0d2436 100%)",
    previewLight: "linear-gradient(145deg, #f4f5f7 0%, #dce6ee 52%, #3d8ec4 100%)",
    radixAccent: "sky",
  },
  {
    id: "rose",
    label: "Rose",
    note: "Frosted rose glass",
    previewDark: "linear-gradient(145deg, #f0b0c4 0%, #c45a78 48%, #3a1824 100%)",
    previewLight: "linear-gradient(145deg, #f4f5f7 0%, #eadfe3 52%, #c45a78 100%)",
    radixAccent: "crimson",
  },
  {
    id: "dusk",
    label: "Dusk",
    note: "Warm copper",
    previewDark: "linear-gradient(145deg, #f0a36a 0%, #c46a48 48%, #3a1c14 100%)",
    previewLight: "linear-gradient(145deg, #f4f5f7 0%, #ebe2dc 52%, #c46a48 100%)",
    radixAccent: "orange",
  },
  {
    id: "field",
    label: "Field",
    note: "Green glass",
    previewDark: "linear-gradient(145deg, #7dcea0 0%, #1f7a4a 48%, #0c2418 100%)",
    previewLight: "linear-gradient(145deg, #f4f5f7 0%, #dde6e1 52%, #1f7a4a 100%)",
    radixAccent: "green",
  },
  {
    id: "graphite",
    label: "Graphite",
    note: "Cool silver glass",
    previewDark: "linear-gradient(145deg, #d5dde6 0%, #7d8794 48%, #1a1e24 100%)",
    previewLight: "linear-gradient(145deg, #f4f5f7 0%, #e0e3e7 52%, #7d8794 100%)",
    radixAccent: "gray",
  },
];

export const MODES: { id: ColorScheme; label: string; note: string }[] = [
  { id: "light", label: "Light mode", note: "Frosted light grey glass" },
  { id: "dark", label: "Dark mode", note: "Deep frosted glass" },
];

const LEGACY_THEMES: Record<string, ThemeId> = {
  dark: "ice-purple",
  light: "rose",
  daylight: "rose",
  signal: "ice-blue",
};

const listeners = new Set<() => void>();

export function isThemeId(value: string | null): value is ThemeId {
  return THEMES.some((theme) => theme.id === value);
}

export function isColorScheme(value: string | null): value is ColorScheme {
  return value === "light" || value === "dark";
}

function normalizeTheme(value: string | null): ThemeId {
  if (isThemeId(value)) return value;
  if (value && value in LEGACY_THEMES) return LEGACY_THEMES[value];
  return "ice-purple";
}

function readSavedTheme(): string | null {
  try {
    return localStorage.getItem(APPEARANCE_KEY);
  } catch {
    return null;
  }
}

export function readTheme(): ThemeId {
  return normalizeTheme(readSavedTheme());
}

export function readMode(): ColorScheme {
  try {
    const saved = localStorage.getItem(APPEARANCE_MODE_KEY);
    if (isColorScheme(saved)) return saved;
    const theme = readSavedTheme();
    if (theme === "light" || theme === "daylight") return "light";
    return "dark";
  } catch {
    return "dark";
  }
}

export function themeById(id: ThemeId): AppearanceTheme {
  return THEMES.find((theme) => theme.id === id) ?? THEMES[0];
}

export function applyAppearance(themeId: ThemeId, mode: ColorScheme) {
  document.documentElement.dataset.theme = themeId;
  document.documentElement.dataset.mode = mode;
  document.documentElement.style.colorScheme = mode;
}

export function storeTheme(id: ThemeId) {
  localStorage.setItem(APPEARANCE_KEY, id);
  applyAppearance(id, readMode());
  listeners.forEach((listener) => listener());
}

export function storeMode(mode: ColorScheme) {
  localStorage.setItem(APPEARANCE_MODE_KEY, mode);
  applyAppearance(readTheme(), mode);
  listeners.forEach((listener) => listener());
}

export function useAppearance() {
  const [theme, setTheme] = useState<ThemeId>(readTheme);
  const [mode, setMode] = useState<ColorScheme>(readMode);

  useEffect(() => {
    const sync = () => {
      setTheme(readTheme());
      setMode(readMode());
    };
    listeners.add(sync);
    const currentTheme = readTheme();
    const currentMode = readMode();
    applyAppearance(currentTheme, currentMode);
    try {
      if (localStorage.getItem(APPEARANCE_KEY) !== currentTheme) {
        localStorage.setItem(APPEARANCE_KEY, currentTheme);
      }
      if (localStorage.getItem(APPEARANCE_MODE_KEY) !== currentMode) {
        localStorage.setItem(APPEARANCE_MODE_KEY, currentMode);
      }
    } catch {
      // The theme still applies for this session.
    }
    return () => {
      listeners.delete(sync);
    };
  }, []);

  return {
    theme,
    mode,
    themes: THEMES,
    modes: MODES,
    scheme: mode,
    radixAccent: themeById(theme).radixAccent,
    setTheme: (id: ThemeId) => {
      storeTheme(id);
      setTheme(id);
    },
    setMode: (next: ColorScheme) => {
      storeMode(next);
      setMode(next);
    },
  };
}
