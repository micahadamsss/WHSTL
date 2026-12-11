import type { SVGProps } from "react";

function Icon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...props}
    />
  );
}

export const PlayIcon = () => (
  <Icon>
    <path d="M8 6.2v11.6L17.5 12 8 6.2Z" />
  </Icon>
);

export const PauseIcon = () => (
  <Icon>
    <path d="M9 6v12M15 6v12" />
  </Icon>
);

export const FastForwardIcon = () => (
  <Icon>
    <path d="M4 7.2v9.6L11 12 4 7.2Z" />
    <path d="M13 7.2v9.6L20 12 13 7.2Z" />
  </Icon>
);

export const RewindIcon = () => (
  <Icon style={{ transform: "scaleX(-1)" }}>
    <path d="M4 7.2v9.6L11 12 4 7.2Z" />
    <path d="M13 7.2v9.6L20 12 13 7.2Z" />
  </Icon>
);

export const NextIcon = () => (
  <Icon>
    <path d="M6 7.2v9.6L14 12 6 7.2Z" />
    <path d="M18 6.5v11" />
  </Icon>
);

export const PreviousIcon = () => (
  <Icon style={{ transform: "scaleX(-1)" }}>
    <path d="M6 7.2v9.6L14 12 6 7.2Z" />
    <path d="M18 6.5v11" />
  </Icon>
);
