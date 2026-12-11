import { useEffect, useState, type ReactNode } from "react";
import { GlassPanel } from "./GlassPanel";
import { TagrLogo } from "./TagrLogo";
import "./sidebar.css";

const COLLAPSED_KEY = "tagr.sidebarCollapsed";

function Glyph({ children }: { children: ReactNode }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  );
}

const TagGlyph = () => (
  <Glyph>
    <path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9-9-9Z" />
    <circle cx="8" cy="8" r="1.5" />
  </Glyph>
);

const SettingsGlyph = () => (
  <Glyph>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1.1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1Z" />
  </Glyph>
);

const ChevronGlyph = ({ flipped }: { flipped: boolean }) => (
  <Glyph>
    <path d={flipped ? "m9 6 6 6-6 6" : "m15 6-6 6 6 6"} />
  </Glyph>
);

export function Sidebar({
  settingsOpen,
  onOpenSettings,
}: {
  settingsOpen?: boolean;
  onOpenSettings?: () => void;
}) {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === "true");

  useEffect(() => {
    localStorage.setItem(COLLAPSED_KEY, String(collapsed));
  }, [collapsed]);

  return (
    <GlassPanel variant="panel" className={collapsed ? "sidebar sidebar--collapsed" : "sidebar"}>
      <div className="sidebar__head">
        {!collapsed && <TagrLogo className="sidebar__brand" />}
        <button
          type="button"
          className="sidebar__icon"
          aria-label={collapsed ? "Expand menu" : "Collapse menu"}
          title={collapsed ? "Expand menu" : "Collapse menu"}
          onClick={() => setCollapsed((value) => !value)}
        >
          <ChevronGlyph flipped={collapsed} />
        </button>
      </div>

      <nav className="sidebar__nav">
        <button
          type="button"
          className="sidebar__item sidebar__item--active"
          title="Tagging Dashboard"
          aria-current="page"
        >
          <TagGlyph />
          {!collapsed && <span>Tagging Dashboard</span>}
        </button>
      </nav>

      <div className="sidebar__footer">
        <button
          type="button"
          className={settingsOpen ? "sidebar__icon sidebar__icon--on" : "sidebar__icon"}
          aria-label="App settings"
          aria-pressed={settingsOpen}
          title="App settings"
          onClick={onOpenSettings}
        >
          <SettingsGlyph />
        </button>
      </div>
    </GlassPanel>
  );
}
