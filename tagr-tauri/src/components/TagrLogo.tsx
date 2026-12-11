import { useId, useState } from "react";

const customMark = "/logo-mark.png";

type TagrLogoProps = {
  variant?: "full" | "mark";
  className?: string;
};

function TagrMarkSvg({ size = 22, className }: { size?: number; className?: string }) {
  const gradId = useId();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden
    >
      <defs>
        <linearGradient id={gradId} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#8b9bff" />
          <stop offset="1" stopColor="#f5c65d" />
        </linearGradient>
      </defs>
      <path fill={`url(#${gradId})`} d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9-9-9Z" />
      <circle cx="8" cy="8" r="1.5" fill="#1a1d26" stroke="#f2f4f8" strokeWidth="0.5" opacity="0.9" />
    </svg>
  );
}

function MarkImage({ size = 22, className }: { size?: number; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <TagrMarkSvg size={size} className={className} />;
  return (
    <img
      src={customMark}
      width={size}
      height={size}
      alt=""
      className={className}
      style={{ display: "block", objectFit: "contain" }}
      onError={() => setBroken(true)}
    />
  );
}

export function TagrMark(props: { size?: number; className?: string }) {
  return <MarkImage {...props} />;
}

export function TagrLogo({ variant = "full", className }: TagrLogoProps) {
  if (variant === "mark") {
    return <MarkImage className={className} />;
  }
  return (
    <span className={className ? `tagr-logo ${className}` : "tagr-logo"}>
      <MarkImage size={20} />
      <span className="tagr-logo__word">TAGR</span>
    </span>
  );
}