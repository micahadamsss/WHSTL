import { useLayoutEffect, useRef } from "react";
import { applyAppearance, useAppearance } from "../lib/appearance";
import "./ambient.css";

function readThemePaint() {
  const styles = getComputedStyle(document.documentElement);
  return {
    base: styles.getPropertyValue("--ambient-base").trim(),
    lift: styles.getPropertyValue("--ambient-lift").trim(),
    glow: styles.getPropertyValue("--glow").trim(),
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

/** Corner washes and blooms painted from the active theme's own lift and glow. */
export function AmbientBackground() {
  const { theme } = useAppearance();
  const rootRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    applyAppearance(theme);
    const { base, lift, glow } = readThemePaint();
    if (!base || !lift || !glow) return;

    const liftFade = fadeSameHue(lift);
    const glowFade = fadeSameHue(glow);

    root.style.background = base;

    const wash = root.querySelector<HTMLElement>(".ambient__base");
    const glowBloom = root.querySelector<HTMLElement>(".ambient__bloom--glow");
    const shadeBloom = root.querySelector<HTMLElement>(".ambient__bloom--shade");

    if (wash) {
      wash.style.background = [
        `radial-gradient(120% 85% at 0% 100%, ${lift}, ${liftFade} 62%)`,
        `radial-gradient(95% 75% at 100% 0%, ${lift}, ${liftFade} 58%)`,
        base,
      ].join(", ");
    }
    if (glowBloom) {
      glowBloom.style.background = `radial-gradient(circle, ${lift} 0%, ${glow} 34%, ${glowFade} 66%)`;
    }
    if (shadeBloom) {
      shadeBloom.style.background = `radial-gradient(circle, ${lift} 0%, ${glow} 34%, ${glowFade} 62%)`;
    }
  }, [theme]);

  return (
    <div className="ambient" aria-hidden ref={rootRef}>
      <div className="ambient__base" />
      <div className="ambient__bloom ambient__bloom--glow" />
      <div className="ambient__bloom ambient__bloom--shade" />
    </div>
  );
}
