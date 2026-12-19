import "./ambient.css";

/** Corner blooms using the active theme's own color family. */
export function AmbientBackground() {
  return (
    <div className="ambient" aria-hidden>
      <div className="ambient__base" />
      <div className="ambient__bloom ambient__bloom--glow" />
      <div className="ambient__bloom ambient__bloom--shade" />
    </div>
  );
}
