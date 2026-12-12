import { useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { useApp } from "../app-context";
import { STAGE_HEIGHT, STAGE_WIDTH, TEXT_LIMITS } from "../bindings/Constants";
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
import { answerIndex, elementAtPoint, isElementId, type ElementId } from "./elements";
import { selectionHeader } from "./PropertiesPanel";
import { bandLimit, clampFrame, editorBand, heldAboveBand, placedObjects, takesLayout } from "../host/layout";
import { freeLayout, frameOfTarget, placeTarget, targetOf, type DrawnParts, type LayoutTarget } from "./layout-edits";
import { measureParts, stageOf } from "./measure";
import { HANDLES, keptOnStage, moveFrame, NO_GUIDES, resizeFrame, type Guides, type Handle } from "./snapping";
import type { Frame } from "../types";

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
  /**
   * Changes the slide as one undo step: an object moved or resized on the
   * canvas. Without it (a category's sample slide) objects stay where they are.
   */
  onPlace?: (change: (slide: Slide) => Slide) => void;
}

/** How far, in screen pixels, the pointer moves before a press on an object drags it, and how near a guide draws it there. */
const DRAG_START_PX = 4;
const SNAP_PX = 8;

/** An object being moved or resized with the pointer. */
interface Drag {
  target: LayoutTarget;
  /** A side or corner being dragged; none while the object moves. */
  handle: Handle | null;
  start: Frame;
  /** Where the press was, in screen pixels, and how large the stage is drawn. */
  from: { x: number; y: number };
  scale: number;
  /** Where the parts were drawn as the drag began (a slide laid out by its type). */
  drawn: DrawnParts;
  /** The other objects' frames, for the guides. */
  others: Frame[];
  /** The frame and guides now; null until the pointer has moved far enough. */
  now: { frame: Frame; guides: Guides } | null;
}

/**
 * The selected slide as the audience will see it. A click selects the part
 * under the pointer, a double click edits it.
 */
export function DesignArea({ quiz, index, slide, context, element, playingBackground, onSelect, onEdit, onMenu, onPlace }: DesignAreaProps) {
  const area = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  // The click that ends a drag selects nothing more.
  const dragged = useRef(false);
  // Where the parts of a slide laid out by its type are drawn, for the frame of the one selected.
  const [drawn, setDrawn] = useState<DrawnParts>({});
  useLayoutEffect(() => {
    const measured = measureParts(area.current);
    setDrawn((before) => (JSON.stringify(before) === JSON.stringify(measured) ? before : measured));
  }, [slide, element]);
  // Where the buzz bar or the joker strip comes over a question: shown on a free layout, whose answers stay above it
  // as they are placed and drawn (`heldAboveBand`, `placeTarget`, `answersClearOf`).
  const band = editorBand(slide, settingsOf(quiz));
  const target = onPlace ? targetOf(slide, element) : null;
  const moved = drag?.now ? placeTarget(slide, drag.target, drag.now.frame, drag.drawn, band) : slide;
  const frame = drag?.now ? drag.now.frame : target ? frameOfTarget(slide, target, drawn, band) : null;

  /** Begins to move `on` (or resize it by `handle`) from a press at `event`. */
  const begin = (event: PointerEvent, on: LayoutTarget, handle: Handle | null) => {
    const found = stageOf(area.current);
    if (!found) return;
    const measured = slide.layout ? {} : measureParts(area.current);
    const start = frameOfTarget(slide, on, measured, band);
    if (!start) return;
    const objects = placedObjects({ ...slide, layout: freeLayout(slide, measured) } as Slide) ?? [];
    // A slide without a picture or video draws no media part: no guide comes to it.
    const drawnObjects = objects.filter((object) => !(object.kind === "part" && object.part === "media" && !slide.picture && !slide.video));
    const others = drawnObjects.filter((object) => ("part" in on ? !(object.kind === "part" && object.part === on.part) : object.item !== on.item)).map((object) => object.frame);
    // The line the answers stop at above the band is a guide too.
    if (band) others.push({ x: 0, y: bandLimit(band), w: STAGE_WIDTH, h: 0 });
    setDrag({ target: on, handle, start, from: { x: event.clientX, y: event.clientY }, scale: found.scale, drawn: measured, others, now: null });
  };
  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const handle = event.target instanceof Element ? (event.target.closest<HTMLElement>("[data-handle]")?.dataset.handle as Handle | undefined) : undefined;
    if (handle && target) {
      event.preventDefault();
      begin(event, target, handle);
      return;
    }
    const pressed = pressedAt(event);
    const on = onPlace ? targetOf(slide, pressed) : null;
    if (!on) return;
    onSelect(pressed);
    begin(event, on, null);
  };
  const onPointerMove = (event: PointerEvent) => {
    if (!drag) return;
    // Released where this area did not hear it (off it, before the drag held the pointer): the press is over.
    if (event.buttons === 0) {
      setDrag(null);
      return;
    }
    const dx = event.clientX - drag.from.x;
    const dy = event.clientY - drag.from.y;
    if (!drag.now) {
      if (Math.hypot(dx, dy) < DRAG_START_PX) return;
      // Held only once it drags, so a plain click still lands on what it pressed.
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    // Alt places it freely, without the guides; Shift keeps a resized object's shape.
    const reach = event.altKey ? null : SNAP_PX / drag.scale;
    // A question's answers stay above the bar's band.
    const answers = "part" in drag.target && drag.target.part === "answers";
    const limit = answers && band ? bandLimit(band) : null;
    const now = drag.handle
      ? resizeFrame(drag.start, drag.handle, dx / drag.scale, dy / drag.scale, event.shiftKey, drag.others, reach, limit)
      : moveFrame(drag.start, dx / drag.scale, dy / drag.scale, drag.others, reach);
    // Kept on the stage as it moves, as it will be once placed (`placeTarget`), with enough of it there to pick it up.
    const kept = drag.handle ? clampFrame(now.frame) : keptOnStage(clampFrame(now.frame));
    setDrag({ ...drag, now: { ...now, frame: answers && !drag.handle ? heldAboveBand(kept, band) : kept } });
  };
  const onPointerUp = () => {
    if (!drag) return;
    const { now, target: placed, drawn: measured } = drag;
    setDrag(null);
    // The click this release makes selects nothing more; one that never comes leaves the next click alone.
    dragged.current = now !== null;
    setTimeout(() => (dragged.current = false));
    if (now) onPlace?.((s) => placeTarget(s, placed, now.frame, measured, band));
  };

  return (
    <FitWarning slide={slide}>
      <div
        ref={area}
        className={drag?.now ? "design-area dragging" : "design-area"}
        data-selected={element}
        data-placing={frame ? "" : undefined}
        data-movable={onPlace && takesLayout(slide.type) ? "" : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => setDrag(null)}
        onDragStart={(e) => e.preventDefault()}
        onClick={(e) => {
          const handled = dragged.current || (e.target instanceof Element && e.target.closest(".layout-overlay"));
          dragged.current = false;
          if (!handled) onSelect(pressedAt(e));
        }}
        onDoubleClick={(e) => onEdit(pressedAt(e))}
        onContextMenu={(e) => {
          e.preventDefault();
          const target = pressedAt(e);
          onSelect(target);
          onMenu(e, target);
        }}
      >
        <SlideBoundary className="design-stage" slide={slide}>
          <DesignStage quiz={quiz} index={index} slide={moved} context={context} playingBackground={playingBackground}>
            {band && moved.layout && <FootBand band={band} fastestFinger={slide.type === "question" && slide.mode === "fastestFinger"} />}
            {frame && <SelectionFrame frame={frame} guides={drag?.now?.guides ?? NO_GUIDES} />}
          </DesignStage>
        </SlideBoundary>
      </div>
    </FitWarning>
  );
}

/** The part of the slide a press means: through the empty part of a free layout's box (`elementAtPoint`). */
function pressedAt(event: MouseEvent | PointerEvent): ElementId {
  return elementAtPoint(document.elementsFromPoint(event.clientX, event.clientY), event.clientX, event.clientY);
}

/**
 * Over the top of the canvas, a warning while the slide's text does not
 * fit even drawn as small as fit-text draws it (`FitReport`): the
 * projector then shows it overflowing. It names the box of a free layout
 * that does not fit. Drawn over the canvas, so the canvas keeps its size
 * when it comes and goes (even mid-drag). Not part of the slide, so
 * neither the projector nor the thumbnails show it. Not a quiz problem
 * either: whether a text fits takes the drawn slide's layout, which
 * quiz-core cannot measure.
 */
function FitWarning({ slide, children }: { slide?: Slide; children: ReactNode }) {
  const { t } = useApp();
  const [tooFull, setTooFull] = useState<string | null>(null);
  const element = tooFull !== null && isElementId(tooFull) ? tooFull : "slide";
  const text =
    tooFull === null ? null : slide && element !== "slide" ? t("boxTooFull", { box: answerIndex(element) !== null ? t("elementAnswers") : selectionHeader(t, slide, 1, element).title }) : t("slideTooFull");
  return (
    <>
      {text && (
        <div className="fit-warning">
          <NoticeBox tone="warn" notice={{ text }} />
        </div>
      )}
      <FitReport value={setTooFull}>{children}</FitReport>
    </>
  );
}

/**
 * The band at the stage's foot that the buzz bar or the joker strip slides
 * into during the show, shaded and named; the projector keeps a free
 * layout's answers above it.
 */
function FootBand({ band, fastestFinger }: { band: Frame; fastestFinger: boolean }) {
  const { t } = useApp();
  return (
    <div className="layout-overlay">
      <div className="layout-foot-band" style={{ top: band.y, height: band.h }}>
        {t(fastestFinger ? "footBandBuzz" : "footBandJoker")}
      </div>
    </div>
  );
}

/** Below this width (or height), in stage pixels, a selected frame shows no handles on those sides, only its corners. */
const SMALL_FRAME = 120;

/**
 * The selected object's frame on the stage, with a handle on each side and
 * corner to resize it, and the guides it came to while it moves.
 */
function SelectionFrame({ frame, guides }: { frame: Frame; guides: Guides }) {
  const { t } = useApp();
  // Handles stay on the stage (which clips what is past its edges): at an edge or past it, drawn inside it.
  const past = { left: Math.max(0, -frame.x), top: Math.max(0, -frame.y), right: Math.max(0, frame.x + frame.w - STAGE_WIDTH), bottom: Math.max(0, frame.y + frame.h - STAGE_HEIGHT) };
  const edges = [
    frame.x <= 0 && "edge-left",
    frame.y <= 0 && "edge-top",
    frame.x + frame.w >= STAGE_WIDTH && "edge-right",
    frame.y + frame.h >= STAGE_HEIGHT && "edge-bottom",
    // A small frame shows only its corners, which would cover it otherwise.
    frame.w < SMALL_FRAME && "narrow",
    frame.h < SMALL_FRAME && "short",
  ].filter(Boolean);
  const style = {
    left: frame.x,
    top: frame.y,
    width: frame.w,
    height: frame.h,
    "--past-left": `${past.left}px`,
    "--past-top": `${past.top}px`,
    "--past-right": `${past.right}px`,
    "--past-bottom": `${past.bottom}px`,
  } as CSSProperties;
  return (
    <div className="layout-overlay">
      <div className={["layout-frame", ...edges].join(" ")} style={style}>
        {HANDLES.map((handle) => (
          <span key={handle} className={`layout-handle ${handle}`} data-handle={handle} title={t("layoutHandleHint")} />
        ))}
      </div>
      {guides.x.map((x) => (
        <span key={`x${x}`} className="layout-guide vertical" style={{ left: x }} />
      ))}
      {guides.y.map((y) => (
        <span key={`y${y}`} className="layout-guide horizontal" style={{ top: y }} />
      ))}
    </div>
  );
}

/** The slide drawn in the design area, with its sound's name and what the editor draws over it (`children`). */
function DesignStage({ quiz, index, slide, context, playingBackground, children }: Pick<DesignAreaProps, "quiz" | "index" | "slide" | "context" | "playingBackground"> & { children?: ReactNode }) {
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
      {children}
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
