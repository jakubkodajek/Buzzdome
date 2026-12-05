import { memo } from "react";
import { DEFAULT_QUIZ_SETTINGS } from "../bindings/Constants";
import { NO_CONTEXT, sameContext, type SlideContext } from "../quiz";
import { screenOf } from "../theme/themes";
import type { GameView, Slide } from "../types";
import { previewView } from "./preview";
import { SlideBoundary } from "./SlideBoundary";
import { SlideScreen } from "./SlideScreen";
import { Stage } from "./Stage";

interface SlideThumbnailProps {
  className: string;
  slide: Slide;
  index: number;
  count: number;
  context: SlideContext;
  /** The quiz shows the answer chart (`QuizSettings.answerChart`), so the answers keep room for it, as on the projector. */
  answerChart?: boolean;
}

/**
 * A slide drawn small, as the audience will see it (styled by `className`,
 * which sets its size). Drawn again only when what it shows changes.
 */
export const SlideThumbnail = memo(function SlideThumbnail(props: SlideThumbnailProps) {
  return (
    <SlideBoundary className={props.className} slide={props.slide}>
      <ThumbnailStage {...props} />
    </SlideBoundary>
  );
}, sameThumbnail);

function ThumbnailStage({ className, slide, index, count, context, answerChart = false }: SlideThumbnailProps) {
  const view = previewView(slide, index, count, "", { ...DEFAULT_QUIZ_SETTINGS, answerChart });
  return (
    <Stage className={className} screen={screenOf(view)} slide={slide} mode="thumbnail">
      <SlideScreen view={view} context={context} clock={null} mode="thumbnail" />
    </Stage>
  );
}

function sameThumbnail(a: SlideThumbnailProps, b: SlideThumbnailProps): boolean {
  return (
    a.className === b.className &&
    a.slide === b.slide &&
    a.index === b.index &&
    a.count === b.count &&
    sameContext(a.context, b.context) &&
    Boolean(a.answerChart) === Boolean(b.answerChart)
  );
}

/**
 * A screen without a slide (the welcome screen, the registration) drawn
 * small from its `view`, as a slide's thumbnail is. Drawn again only when
 * the view changes.
 */
export const ScreenThumbnail = memo(function ScreenThumbnail({ className, view }: { className: string; view: GameView }) {
  return (
    <SlideBoundary className={className} view={view}>
      <Stage className={className} screen={screenOf(view)} slide={null} mode="thumbnail">
        <SlideScreen view={view} context={NO_CONTEXT} clock={null} mode="thumbnail" />
      </Stage>
    </SlideBoundary>
  );
});
