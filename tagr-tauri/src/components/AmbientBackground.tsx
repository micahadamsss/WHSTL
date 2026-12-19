import { useLayoutEffect, useRef } from "react";
import { applyAppearance, useAppearance } from "../lib/appearance";
import "./ambient.css";

function readThemePaint() {
  const styles = getComputedStyle(document.documentElement);
  return {
    base: styles.getPropertyValue("--ambient-base").trim(),
    lift: styles.getPropertyValue("--ambient-lift").trim(),
  };
}

function fadeSameHue(color: string) {
  const value = color.trim();
  const hex = value.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = Number.parseInt(hex[1], 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, 0)`;
  }
  const rgb = value.match(/^rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)/i);
  if (rgb) return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, 0)`;
  return `rgb(from ${value} r g b / 0)`;
}

/** Corner wash painted from the active theme's own lift. */
export function AmbientBackground() {
  const { theme } = useAppearance();
  const rootRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    applyAppearance(theme);
    const { base, lift } = readThemePaint();
    if (!base || !lift) return;

    const liftFade = fadeSameHue(lift);
    root.style.background = base;

    const wash = root.querySelector<HTMLElement>(".ambient__base");
    if (wash) {
      wash.style.background = [
        `radial-gradient(120% 85% at 0% 100%, ${lift}, ${liftFade} 62%)`,
        `radial-gradient(95% 75% at 100% 0%, ${lift}, ${liftFade} 58%)`,
        base,
      ].join(", ");
    }
  }, [theme]);

  return (
    <div className="ambient" aria-hidden ref={rootRef}>
      <div className="ambient__base" />
    </div>
  );
}
