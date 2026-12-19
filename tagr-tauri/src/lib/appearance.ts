import { useEffect, useState } from "react";

export const APPEARANCE_KEY = "tagr.appearance";

export type ThemeId = "ice-purple" | "ice-blue" | "daylight" | "dusk" | "field" | "graphite";
export type ColorScheme = "dark" | "light";

export type AppearanceTheme = {
  id: ThemeId;
  label: string;
  note: string;
  scheme: ColorScheme;
  preview: string;
  radixAccent: "violet" | "sky" | "blue" | "orange" | "green" | "gray";
};

export const THEMES: AppearanceTheme[] = [
  {
    id: "ice-purple",
    label: "Ice Purple",
    note: "Frosted violet glass",
    scheme: "dark",
    preview: "linear-gradient(145deg, #3a2468 0%, #161226 52%, #c9b6ff 140%)",
    radixAccent: "violet",
  },
  {
    id: "ice-blue",
    label: "Ice Blue",
    note: "Frosted blue glass",
    scheme: "dark",
    preview: "linear-gradient(145deg, #163a58 0%, #0b1622 52%, #9fd4ff 140%)",
    radixAccent: "sky",
  },
  {
    id: "daylight",
    label: "Daylight",
    note: "Pale glass",
    scheme: "light",
    preview: "linear-gradient(145deg, #f7fbff 0%, #e7eef6 52%, #8eb4d8 140%)",
    radixAccent: "blue",
  },
  {
    id: "dusk",
    label: "Dusk",
    note: "Warm copper",
    scheme: "dark",
    preview: "linear-gradient(145deg, #4a241c 0%, #1a100e 52%, #f0a36a 140%)",
    radixAccent: "orange",
  },
  {
    id: "field",
    label: "Field",
    note: "Green glass",
    scheme: "dark",
    preview: "linear-gradient(145deg, #0e3d28 0%, #07140e 52%, #7dcea0 140%)",
    radixAccent: "green",
  },
  {
    id: "graphite",
    label: "Graphite",
    note: "Cool silver glass",
    scheme: "dark",
    preview: "linear-gradient(145deg, #2a3038 0%, #12151a 52%, #c5ced8 140%)",
    radixAccent: "gray",
  },
];

const LEGACY_THEMES: Record<string, ThemeId> = {
  dark: "ice-purple",
  light: "daylight",
  signal: "ice-blue",
};

const listeners = new Set<() => void>();

export function isThemeId(value: string | null): value is ThemeId {
  return THEMES.some((theme) => theme.id === value);
}

function normalizeTheme(value: string | null): ThemeId {
  if (isThemeId(value)) return value;
  if (value && value in LEGACY_THEMES) return LEGACY_THEMES[value];
  return "ice-purple";
}

export function readTheme(): ThemeId {
  try {
    return normalizeTheme(localStorage.getItem(APPEARANCE_KEY));
  } catch {
    return "ice-purple";
  }
}

export function themeById(id: ThemeId): AppearanceTheme {
  return THEMES.find((theme) => theme.id === id) ?? THEMES[0];
}

export function applyTheme(id: ThemeId) {
  const theme = themeById(id);
  document.documentElement.dataset.theme = theme.id;
  document.documentElement.style.colorScheme = theme.scheme;
}

export function storeTheme(id: ThemeId) {
  localStorage.setItem(APPEARANCE_KEY, id);
  applyTheme(id);
  listeners.forEach((listener) => listener());
}

export function useAppearance() {
  const [theme, setTheme] = useState<ThemeId>(readTheme);

  useEffect(() => {
    const sync = () => setTheme(readTheme());
    listeners.add(sync);
    const current = readTheme();
    applyTheme(current);
    try {
      if (localStorage.getItem(APPEARANCE_KEY) !== current) localStorage.setItem(APPEARANCE_KEY, current);
    } catch {
      // The theme still applies for this session.
    }
    return () => {
      listeners.delete(sync);
    };
  }, []);

  return {
    theme,
    themes: THEMES,
    scheme: themeById(theme).scheme,
    radixAccent: themeById(theme).radixAccent,
    setTheme: (id: ThemeId) => {
      storeTheme(id);
      setTheme(id);
    },
  };
}
