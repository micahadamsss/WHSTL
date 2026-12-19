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

    root.style.background = base;

    const wash = root.querySelector<HTMLElement>(".ambient__base");
    const glowBloom = root.querySelector<HTMLElement>(".ambient__bloom--glow");
    const shadeBloom = root.querySelector<HTMLElement>(".ambient__bloom--shade");

    if (wash) {
      wash.style.background = [
        `radial-gradient(120% 85% at 0% 100%, ${lift}, transparent 62%)`,
        `radial-gradient(95% 75% at 100% 0%, ${lift}, transparent 58%)`,
        base,
      ].join(", ");
    }
    if (glowBloom) {
      glowBloom.style.background = `radial-gradient(circle, ${lift} 0%, ${glow} 34%, transparent 66%)`;
    }
    if (shadeBloom) {
      shadeBloom.style.background = `radial-gradient(circle, ${lift} 0%, ${glow} 34%, transparent 62%)`;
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
