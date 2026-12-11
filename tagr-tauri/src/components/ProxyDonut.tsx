type ProxyDonutProps = {
  progress: number;
};

const RADIUS = 6;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function ProxyDonut({ progress }: ProxyDonutProps) {
  const amount = Math.min(1, Math.max(0, progress));
  const offset = CIRCUMFERENCE * (1 - amount);

  return (
    <svg
      className="proxy-donut"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(amount * 100)}
      aria-label="Smoothing playback"
    >
      <circle cx="8" cy="8" r={RADIUS} />
      {amount > 0 && (
        <circle
          className="proxy-donut__fill"
          cx="8"
          cy="8"
          r={RADIUS}
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={offset}
        />
      )}
    </svg>
  );
}
