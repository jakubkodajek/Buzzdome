// One command of the Director's command panel: an icon over its label,
// and a hint under it; a compact one shows its label as a pointer's tip.

import type { ReactNode } from "react";

/**
 * A command; `pressed`: a toggle, pressed while what it shows is on (the
 * ranking on the projector); `compact`: one of a row, its label under its
 * icon and in full as its tooltip.
 */
export function CommandButton(props: {
  icon: ReactNode;
  label: string;
  hint?: string;
  tone?: "good" | "bad";
  pressed?: boolean;
  /** A button that shows or hides a part: whether the part shows. */
  expanded?: boolean;
  disabled?: boolean;
  compact?: boolean;
  /** What a pointer over it says, and a screen reader; a compact button's label by default. */
  title?: string;
  onClick: () => void;
}) {
  return (
    <button
      className={`command ${props.tone ?? ""} ${props.compact ? "compact" : ""}`}
      aria-pressed={props.pressed}
      aria-expanded={props.expanded}
      title={props.title ?? (props.compact ? props.label : undefined)}
      aria-label={props.title ?? (props.compact ? props.label : undefined)}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <span className="command-icon">{props.icon}</span>
      <span className="command-label">
        {props.label}
        {props.hint && <small>{props.hint}</small>}
      </span>
    </button>
  );
}
