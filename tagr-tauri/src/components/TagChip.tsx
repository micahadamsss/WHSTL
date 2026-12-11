import type { ButtonHTMLAttributes, CSSProperties, HTMLAttributes, ReactNode } from "react";

type Shared = {
  /** Category color. Inherited from an ancestor when omitted. */
  color?: string;
  selected?: boolean;
  disabled?: boolean;
  onRemove?: () => void;
  removeLabel?: string;
  children: ReactNode;
  className?: string;
};

type TagChipProps = Shared &
  (
    | ({ onClick: () => void } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "color" | "onClick" | "children">)
    | ({ onClick?: undefined } & Omit<HTMLAttributes<HTMLSpanElement>, "color" | "children">)
  );

/**
 * Every tag bubble in TAGR. New tags should use this so they match the tagging dashboard,
 * including the remove button.
 */
export function TagChip({
  color,
  selected,
  disabled,
  onClick,
  onRemove,
  removeLabel = "Remove",
  children,
  className,
  style,
  ...rest
}: TagChipProps) {
  const classes = [
    "tag-choice",
    selected ? "tag-choice--on" : "",
    onRemove ? "tag-choice--removable" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  const chipStyle = (
    color ? { ...style, "--tag-color": color } : style
  ) as CSSProperties | undefined;
  const remove = onRemove ? (
    <button
      type="button"
      className="tag-choice__remove"
      aria-label={removeLabel}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        event.preventDefault();
        onRemove();
      }}
    >
      ×
    </button>
  ) : null;

  if (onClick && onRemove) {
    return (
      <span className={classes} style={chipStyle} {...(rest as HTMLAttributes<HTMLSpanElement>)}>
        <button type="button" className="tag-choice__main" disabled={disabled} onClick={onClick}>
          {children}
        </button>
        {remove}
      </span>
    );
  }

  if (onClick) {
    return (
      <button
        type="button"
        className={classes}
        style={chipStyle}
        disabled={disabled}
        onClick={onClick}
        {...rest}
      >
        {children}
      </button>
    );
  }

  return (
    <span className={classes} style={chipStyle} {...rest}>
      {children}
      {remove}
    </span>
  );
}
