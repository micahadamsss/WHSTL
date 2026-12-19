import { useEffect, useState } from "react";

export const APPEARANCE_KEY = "tagr.appearance";
export const APPEARANCE_MODE_KEY = "tagr.appearanceMode";

export type ThemeId = "ice-purple" | "ice-blue" | "rose" | "dusk" | "field" | "graphite";

export type AppearanceTheme = {
  id: ThemeId;
  label: string;
  note: string;
  preview: string;
  radixAccent: "violet" | "sky" | "crimson" | "orange" | "green" | "gray";
};

export const THEMES: AppearanceTheme[] = [
  {
    id: "ice-purple",
    label: "Ice Purple",
    note: "Frosted violet glass",
    preview: "linear-gradient(145deg, #b6a4ea 0%, #8d74d6 48%, #120e1c 100%)",
    radixAccent: "violet",
  },
  {
    id: "ice-blue",
    label: "Ice Blue",
    note: "Frosted blue glass",
    preview: "linear-gradient(145deg, #7db8e0 0%, #3d8ec4 48%, #08151e 100%)",
    radixAccent: "sky",
  },
  {
    id: "rose",
    label: "Rose",
    note: "Frosted rose glass",
    preview: "linear-gradient(145deg, #e198ad 0%, #c45a78 48%, #1a0e11 100%)",
    radixAccent: "crimson",
  },
  {
    id: "dusk",
    label: "Dusk",
    note: "Warm copper",
    preview: "linear-gradient(145deg, #e0a087 0%, #c46a48 48%, #1c120e 100%)",
    radixAccent: "orange",
  },
  {
    id: "field",
    label: "Field",
    note: "Green glass",
    preview: "linear-gradient(145deg, #51b882 0%, #1f7a4a 48%, #08140e 100%)",
    radixAccent: "green",
  },
  {
    id: "graphite",
    label: "Graphite",
    note: "Cool silver glass",
    preview: "linear-gradient(145deg, #aab5c3 0%, #7d8794 48%, #101318 100%)",
    radixAccent: "gray",
  },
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

export function themeById(id: ThemeId): AppearanceTheme {
  return THEMES.find((theme) => theme.id === id) ?? THEMES[0];
}

export function applyAppearance(themeId: ThemeId) {
  document.documentElement.dataset.theme = themeId;
  document.documentElement.dataset.mode = "dark";
  document.documentElement.style.colorScheme = "dark";
}

export function storeTheme(id: ThemeId) {
  localStorage.setItem(APPEARANCE_KEY, id);
  applyAppearance(id);
  listeners.forEach((listener) => listener());
}

export function useAppearance() {
  const [theme, setTheme] = useState<ThemeId>(readTheme);

  useEffect(() => {
    const sync = () => {
      setTheme(readTheme());
    };
    listeners.add(sync);
    const currentTheme = readTheme();
    applyAppearance(currentTheme);
    try {
      if (localStorage.getItem(APPEARANCE_KEY) !== currentTheme) {
        localStorage.setItem(APPEARANCE_KEY, currentTheme);
      }
      if (localStorage.getItem(APPEARANCE_MODE_KEY) !== "dark") {
        localStorage.setItem(APPEARANCE_MODE_KEY, "dark");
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
    themes: THEMES,
    scheme: "dark" as const,
    radixAccent: themeById(theme).radixAccent,
    setTheme: (id: ThemeId) => {
      storeTheme(id);
      setTheme(id);
    },
  };
}
