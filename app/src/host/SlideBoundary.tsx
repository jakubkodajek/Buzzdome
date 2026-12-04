import type { ReactNode } from "react";
import { useApp } from "../app-context";
import { ErrorBoundary } from "../error-boundary";
import { WarningIcon } from "../icons";
import type { GameView, Slide } from "../types";

/** What a boundary draws: a slide, or a screen without one (the welcome screen, the registration) as its view. */
type Drawn = { slide: Slide } | { view: GameView };

/**
 * Draws `slide` (or the screen `view`) with `children`, a box styled by
 * `className`. One that fails to render shows so in that box, and the list
 * or editor around it keeps working; it is drawn again once it changes, as
 * when the quizmaster edits it.
 */
export function SlideBoundary({ className, children, ...drawn }: { className: string; children: ReactNode } & Drawn) {
  const { t } = useApp();
  return (
    <ErrorBoundary
      resetOn={"slide" in drawn ? drawn.slide : drawn.view}
      fallback={(message) => {
        const text = t("slideNotShown", { message });
        return (
          <div className={`${className} slide-failed`} role="alert" title={text}>
            <WarningIcon />
            <span>{text}</span>
          </div>
        );
      }}
    >
      {children}
    </ErrorBoundary>
  );
}
