import { useEffect, useState, type ReactNode } from "react";
import { GlassPanel } from "./GlassPanel";
import "./control-panel.css";

const COLLAPSED_KEY = "tagr.controlsCollapsed";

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

const ChevronGlyph = ({ flipped }: { flipped: boolean }) => (
  <Glyph>
    <path d={flipped ? "m9 6 6 6-6 6" : "m15 6-6 6 6 6"} />
  </Glyph>
);

const FolderGlyph = () => (
  <Glyph>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
  </Glyph>
);

const SlidersGlyph = () => (
  <Glyph>
    <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
    <circle cx="16" cy="6" r="2" />
    <circle cx="10" cy="12" r="2" />
    <circle cx="18" cy="18" r="2" />
  </Glyph>
);

const InfoGlyph = () => (
  <Glyph>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 8h.01" />
  </Glyph>
);

type ControlPanelProps = {
  children: ReactNode;
  onPickFolder: () => void;
  onEditSetup: () => void;
};

/** Left column holding footage, tagging setup and clip info; collapses to an icon rail. */
export function ControlPanel({ children, onPickFolder, onEditSetup }: ControlPanelProps) {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === "true");

  useEffect(() => {
    localStorage.setItem(COLLAPSED_KEY, String(collapsed));
  }, [collapsed]);

  const rail = (label: string, icon: ReactNode, onClick: () => void) => (
    <button
      type="button"
      className="control-panel__icon"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {icon}
    </button>
  );

  return (
    <GlassPanel
      variant="panel"
      className={collapsed ? "control-panel control-panel--collapsed" : "control-panel"}
    >
      <div className="control-panel__head">
        {!collapsed && <span className="section-label">Session</span>}
        {rail(
          collapsed ? "Expand panel" : "Collapse panel",
          <ChevronGlyph flipped={collapsed} />,
          () => setCollapsed((value) => !value),
        )}
      </div>
      {collapsed ? (
        <div className="control-panel__rail">
          {rail("Choose footage folder", <FolderGlyph />, onPickFolder)}
          {rail("Edit tagging setup", <SlidersGlyph />, onEditSetup)}
          {rail("Show clip info", <InfoGlyph />, () => setCollapsed(false))}
        </div>
      ) : (
        <div className="control-panel__body">{children}</div>
      )}
    </GlassPanel>
  );
}
