import "./ambient.css";

/** Corner blooms matching Python `AmbientBackground` / theme tokens. */
export function AmbientBackground() {
  return (
    <div className="ambient" aria-hidden>
      <div className="ambient__base" />
      <div className="ambient__bloom ambient__bloom--purple" />
      <div className="ambient__bloom ambient__bloom--gold" />
    </div>
  );
}