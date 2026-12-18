import { useEffect, useState } from "react";

export const APPEARANCE_KEY = "tagr.appearance";

export type ThemeId = "dark" | "light" | "dusk" | "signal" | "field";
export type ColorScheme = "dark" | "light";

export type AppearanceTheme = {
  id: ThemeId;
  label: string;
  note: string;
  scheme: ColorScheme;
  preview: string;
};

export const THEMES: AppearanceTheme[] = [
  {
    id: "dark",
    label: "Dark",
    note: "Purple and gold",
    scheme: "dark",
    preview: "linear-gradient(145deg, #2a0d4a 0%, #12061f 46%, #f5c65d 140%)",
  },
  {
    id: "light",
    label: "Light",
    note: "Daylight glass",
    scheme: "light",
    preview: "linear-gradient(145deg, #efe4ff 0%, #f7f3ea 48%, #e7b15a 140%)",
  },
  {
    id: "dusk",
    label: "Dusk",
    note: "Warm copper",
    scheme: "dark",
    preview: "linear-gradient(145deg, #4a1828 0%, #1a0c10 50%, #f0a36a 140%)",
  },
  {
    id: "signal",
    label: "Signal",
    note: "Blue ice",
    scheme: "dark",
    preview: "linear-gradient(145deg, #0c3a52 0%, #061018 52%, #9fd7ff 140%)",
  },
  {
    id: "field",
    label: "Field",
    note: "Green and brass",
    scheme: "dark",
    preview: "linear-gradient(145deg, #0e3d28 0%, #07140e 50%, #e4c36a 140%)",
  },
];

const listeners = new Set<() => void>();

export function isThemeId(value: string | null): value is ThemeId {
  return THEMES.some((theme) => theme.id === value);
}

export function readTheme(): ThemeId {
  try {
    const saved = localStorage.getItem(APPEARANCE_KEY);
    return isThemeId(saved) ? saved : "dark";
  } catch {
    return "dark";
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
    applyTheme(readTheme());
    return () => {
      listeners.delete(sync);
    };
  }, []);

  return {
    theme,
    themes: THEMES,
    scheme: themeById(theme).scheme,
    setTheme: (id: ThemeId) => {
      storeTheme(id);
      setTheme(id);
    },
  };
}
