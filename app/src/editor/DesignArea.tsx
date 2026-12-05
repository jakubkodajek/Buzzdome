import { useState, type MouseEvent, type ReactNode } from "react";
import { useApp } from "../app-context";
import { TEXT_LIMITS } from "../bindings/Constants";
import { FitReport } from "../host/fit-text";
import { previewView } from "../host/preview";
import { SlideBoundary } from "../host/SlideBoundary";
import { SlideScreen } from "../host/SlideScreen";
import { Stage } from "../host/Stage";
import { SoundIcon } from "../icons";
import { mediaFileName } from "../media";
import { NoticeBox } from "../notice";
import { NO_CONTEXT, settingsOf, type SlideContext } from "../quiz";
import { screenOf } from "../theme/themes";
import type { GameView, Quiz, Slide } from "../types";
import { elementAt, type ElementId } from "./elements";

interface DesignAreaProps {
  quiz: Quiz;
  index: number;
  slide: Slide;
  context: SlideContext;
  /** The part of the slide that is selected; outlined. */
  element: ElementId;
  /** The background video plays (it shows its first frame otherwise). */
  playingBackground: boolean;
  onSelect: (element: ElementId) => void;
  onEdit: (element: ElementId) => void;
  onMenu: (event: MouseEvent, element: ElementId) => void;
}

/**
 * The selected slide as the audience will see it. A click selects the part
 * under the pointer, a double click edits it.
 */
export function DesignArea({ quiz, index, slide, context, element, playingBackground, onSelect, onEdit, onMenu }: DesignAreaProps) {
  return (
    <FitWarning>
      <div
        className="design-area"
        data-selected={element}
        onClick={(e) => onSelect(elementAt(e.target))}
        onDoubleClick={(e) => onEdit(elementAt(e.target))}
        onContextMenu={(e) => {
          e.preventDefault();
          const target = elementAt(e.target);
          onSelect(target);
          onMenu(e, target);
        }}
      >
        <SlideBoundary className="design-stage" slide={slide}>
          <DesignStage quiz={quiz} index={index} slide={slide} context={context} playingBackground={playingBackground} />
        </SlideBoundary>
      </div>
    </FitWarning>
  );
}

/**
 * Above the canvas, a warning while the slide's text does not fit even
 * drawn as small as fit-text draws it (`FitReport`): the projector then
 * shows it overflowing. Not part of the slide, so neither the projector
 * nor the thumbnails show it. Not a quiz problem either: whether a text
 * fits takes the drawn slide's layout, which quiz-core cannot measure.
 */
function FitWarning({ children }: { children: ReactNode }) {
  const { t } = useApp();
  const [tooFull, setTooFull] = useState(false);
  return (
    <>
      {tooFull && <NoticeBox tone="warn" notice={{ text: t("slideTooFull") }} />}
      <FitReport value={setTooFull}>{children}</FitReport>
    </>
  );
}

/** The slide drawn in the design area, with its sound's name. */
function DesignStage({ quiz, index, slide, context, playingBackground }: Pick<DesignAreaProps, "quiz" | "index" | "slide" | "context" | "playingBackground">) {
  const { t } = useApp();
  const view = previewView(slide, index, quiz.slides.length, quiz.title, settingsOf(quiz));
  return (
    <Stage className="design-stage" screen={screenOf(view)} slide={slide} mode="preview" playingBackground={playingBackground}>
      <SlideScreen view={view} context={context} clock={null} mode="preview" />
      {slide.sound && (
        <div className="sound-badge" data-element="sound" title={t("mediaSound")}>
          <SoundIcon />
          <span>{mediaFileName(slide.sound.file)}</span>
        </div>
      )}
    </Stage>
  );
}

/** A screen without a slide (the welcome screen, the registration) on the canvas, as the audience will see it. */
export function ScreenArea({ view }: { view: GameView }) {
  return (
    <FitWarning>
      <div className="design-area">
        <SlideBoundary className="design-stage" view={view}>
          <Stage className="design-stage" screen={screenOf(view)} slide={null} mode="preview">
            <SlideScreen view={view} context={NO_CONTEXT} clock={null} mode="preview" />
          </Stage>
        </SlideBoundary>
      </div>
    </FitWarning>
  );
}

/** The quizmaster's notes of the slide, under the design area. */
export function NotesBox({ notes, onChange }: { notes: string; onChange: (notes: string) => void }) {
  const { t } = useApp();
  return <textarea className="notes-box" aria-label={t("notes")} maxLength={TEXT_LIMITS.notes} placeholder={t("notesPlaceholder")} value={notes} onChange={(e) => onChange(e.target.value)} />;
}
