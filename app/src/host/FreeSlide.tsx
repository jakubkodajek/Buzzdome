import { useContext, useLayoutEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";
import { useApp } from "../app-context";
import { mediaFileName, useMediaUrl } from "../media";
import { firstFailure, useFailedFiles, type ScreenMode } from "../slide-media";
import { useTheme } from "../theme/context";
import { textStyleCss } from "../theme/slide-style";
import type { Frame, SlidePart } from "../types";
import { fitScale, FitReport, MIN_FIT, overflowsBox } from "./fit-text";
import { type PlacedObject } from "./layout";

/** What a slide draws for each of its parts in a free layout; a part it does not have now (no picture) draws nothing. */
export type FreeParts = Partial<Record<SlidePart, ReactNode>>;

/**
 * The height of a question's bar (slide.css `.info-panel`): its frame
 * scales the bar to its height, so a lower frame draws a smaller clock.
 */
const TIMER_BAR_HEIGHT = 160;

/**
 * A slide drawn in its free layout (`placedObjects`): each object in its
 * frame, back to front, then `overlays` over them all (the buzz bar). A
 * text that does not fit its frame is drawn smaller (`useFitFrames`); a
 * picture or a video is drawn whole within its frame. `fit` is what the
 * slide shows, so the frames are fitted again when it changes. Each
 * object is marked for the editor: a part as the part it is
 * (`partElement`), an object of the layout's own as `item-<place>`.
 */
export function FreeSlide(props: {
  className: string;
  objects: PlacedObject[];
  parts: FreeParts;
  /** The element the editor selects for a part. */
  partElement: (part: SlidePart) => string;
  mode: ScreenMode;
  fit: unknown[];
  overlays?: ReactNode;
}) {
  const { className, objects, parts, partElement, mode, fit, overlays } = props;
  const { t } = useApp();
  const screen = useRef<HTMLDivElement>(null);
  const themeId = useTheme()?.id ?? null;
  useFitFrames(screen, JSON.stringify([...fit, objects, themeId]));
  return (
    <div ref={screen} className={`free-slide ${className}`}>
      {objects.map((object) => {
        switch (object.kind) {
          case "part": {
            const drawn = parts[object.part];
            if (drawn === undefined || drawn === null || drawn === false) return null;
            const element = partElement(object.part);
            if (object.part === "timer") {
              const scale = object.frame.h / TIMER_BAR_HEIGHT;
              return (
                <div key={`part-${object.part}`} className="free-box free-timer" data-element={element} style={frameStyle(object.frame)}>
                  <div className="free-scaled" style={{ width: object.frame.w / scale, height: TIMER_BAR_HEIGHT, transform: `scale(${scale})` }}>
                    {drawn}
                  </div>
                </div>
              );
            }
            if (object.part === "media") {
              return (
                <div key="part-media" className="free-box free-media" style={frameStyle(object.frame)}>
                  {drawn}
                </div>
              );
            }
            return (
              <FitBox key={`part-${object.part}`} className={`free-box free-${object.part}`} element={element} frame={object.frame}>
                {drawn}
              </FitBox>
            );
          }
          case "picture":
            return <FreePicture key={`item-${object.item}`} file={object.file} frame={object.frame} element={`item-${object.item}`} mode={mode} />;
          case "text":
            return (
              <FitBox key={`item-${object.item}`} className="free-box free-text-box" element={`item-${object.item}`} frame={object.frame}>
                <p className="slide-text free-text" style={textStyleCss(object.style, "text")}>
                  {object.text || (mode !== "preview" ? "" : <span className="placeholder">{t("textBoxPlaceholder")}</span>)}
                </p>
              </FitBox>
            );
        }
      })}
      {overlays}
    </div>
  );
}

/** Where a frame puts its box on the stage. */
function frameStyle({ x, y, w, h }: Frame): CSSProperties {
  return { left: x, top: y, width: w, height: h };
}

/**
 * A box whose content is drawn smaller when it does not fit
 * (`useFitFrames`): the content is laid out in a box larger by the scale
 * and scaled down into the frame, so its text wraps as it would at the
 * smaller size.
 */
function FitBox({ className, element, frame, children }: { className: string; element: string; frame: Frame; children: ReactNode }) {
  return (
    <div className={className} data-element={element} style={frameStyle(frame)}>
      <div className="free-fit" data-width={frame.w} data-height={frame.h}>
        {children}
      </div>
    </div>
  );
}

/**
 * A picture of the layout's own, whole within its frame. A file that does
 * not load shows nothing in the show, where the Director is told once for
 * each file (`firstFailure`, as `SlideMedia`); the editor names it in its
 * frame, so it can be picked again.
 */
function FreePicture({ file, frame, element, mode }: { file: string; frame: Frame; element: string; mode: ScreenMode }) {
  const { t, fail } = useApp();
  const url = useMediaUrl()(file);
  const files = useFailedFiles();
  const failed = url === null || files.failed(url);
  const onError = () => {
    if (url === null) return;
    files.fail(url);
    if (mode === "show" && firstFailure(files.root, url)) fail(t("slideMediaFailed", { file: mediaFileName(file) }));
  };
  return (
    <div className="free-box free-picture" data-element={element} style={frameStyle(frame)}>
      {!failed && <img key={url} src={url} alt="" onError={onError} />}
      {failed && mode !== "show" && (
        <span className="free-picture-missing">
          {mediaFileName(file)}: {t("mediaMissing")}
        </span>
      )}
    </div>
  );
}

/**
 * Whether a fitted box's content does not fit it: taller than the box by
 * more than its letters' overhang (`overflowsBox`), or an answer's text
 * taller than its tile. Only heights count: a long word wraps (slide.css),
 * and marks drawn past a tile's corner (the tick of a right answer) are no
 * text that does not fit.
 */
function overflows(box: HTMLElement): boolean {
  const text = box.firstElementChild ?? box;
  if (overflowsBox({ scrollHeight: box.scrollHeight, clientHeight: box.clientHeight, fontSizePx: parseFloat(getComputedStyle(text).fontSize) || 0 })) return true;
  return [...box.querySelectorAll<HTMLElement>(".answer")].some((tile) => {
    const text = tile.querySelector<HTMLElement>(".answer-text");
    return text !== null && (text.offsetTop < -1 || text.offsetTop + text.offsetHeight > tile.clientHeight + 1);
  });
}

/** Draws `box` (a `.free-fit`) at `scale`: laid out larger by it and scaled down into its frame. */
function setScale(box: HTMLElement, scale: number) {
  // Read by the editor, which notes a text drawn much smaller than set.
  box.dataset.scale = String(scale);
  box.style.width = `${Number(box.dataset.width) / scale}px`;
  box.style.height = `${Number(box.dataset.height) / scale}px`;
  box.style.transform = scale === 1 ? "" : `scale(${scale})`;
}

/**
 * Fits each box of a free layout on its own: as large as its content fits,
 * down to the floor (`MIN_FIT`). Fitted again when `content` changes and
 * once a font has loaded; a box that still does not fit at the floor is
 * told to `FitReport`, so the editor warns.
 */
function useFitFrames(screen: RefObject<HTMLElement | null>, content: string) {
  const report = useContext(FitReport);
  useLayoutEffect(() => {
    const element = screen.current;
    if (!element) return;
    const fit = () => {
      const boxes = [...element.querySelectorAll<HTMLElement>(".free-fit")];
      let tooFull: string | null = null;
      for (const box of boxes) {
        const scale = fitScale((tried) => {
          setScale(box, tried);
          return overflows(box);
        }, MIN_FIT);
        setScale(box, scale);
        // Named by its element, so the editor says which box it is.
        if (tooFull === null && overflows(box)) tooFull = box.parentElement?.dataset.element ?? "slide";
      }
      report?.(tooFull);
    };
    fit();
    document.fonts?.addEventListener("loadingdone", fit);
    return () => {
      document.fonts?.removeEventListener("loadingdone", fit);
      report?.(null);
    };
  }, [screen, content, report]);
}
