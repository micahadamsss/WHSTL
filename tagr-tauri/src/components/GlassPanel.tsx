import type { ReactNode } from "react";
import "./glass-panel.css";

type GlassPanelProps = {
  children: ReactNode;
  className?: string;
  /** Taller radius for shell panels (sidebar) vs cards */
  variant?: "card" | "panel";
  style?: React.CSSProperties;
};

export function GlassPanel({
  children,
  className = "",
  variant = "card",
  style,
}: GlassPanelProps) {
  return (
    <div
      className={`glass-panel glass-panel--${variant} ${className}`.trim()}
      style={style}
    >
      <div className="glass-panel__inner">{children}</div>
    </div>
  );
}