import { useEffect, useState } from "react";

export const PANEL_LAYOUT_KEY = "tagr.panelLayout";

export type PanelLayoutId = "1" | "2" | "3" | "4";

export const PANEL_LAYOUTS: { id: PanelLayoutId; label: string }[] = [
  { id: "1", label: "Layout 1" },
  { id: "2", label: "Layout 2" },
  { id: "3", label: "Layout 3" },
  { id: "4", label: "Layout 4" },
];

const listeners = new Set<() => void>();

export function isPanelLayoutId(value: string | null): value is PanelLayoutId {
  return value === "1" || value === "2" || value === "3" || value === "4";
}

export function readPanelLayout(): PanelLayoutId {
  try {
    const saved = localStorage.getItem(PANEL_LAYOUT_KEY);
    return isPanelLayoutId(saved) ? saved : "3";
  } catch {
    return "3";
  }
}

export function storePanelLayout(id: PanelLayoutId) {
  localStorage.setItem(PANEL_LAYOUT_KEY, id);
  listeners.forEach((listener) => listener());
}

export function usePanelLayout() {
  const [layout, setLayout] = useState<PanelLayoutId>(readPanelLayout);

  useEffect(() => {
    const sync = () => setLayout(readPanelLayout());
    listeners.add(sync);
    return () => {
      listeners.delete(sync);
    };
  }, []);

  return {
    layout,
    layouts: PANEL_LAYOUTS,
    setLayout: (id: PanelLayoutId) => {
      storePanelLayout(id);
      setLayout(id);
    },
  };
}
