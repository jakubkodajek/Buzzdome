// Placing what a slide shows anywhere on it (its free layout, layout-edits.ts):
// text boxes and further pictures added, an object brought to the front or
// sent to the back, nudged with the arrow keys or removed, and the slide
// given back its own layout. Moving and resizing with the pointer is the
// design area's (DesignArea.tsx).

import { useEffect, useRef } from "react";
import { useApp } from "../app-context";
import { editorBand, frameOf, heldAboveBand, takesLayout } from "../host/layout";
import { BringFrontIcon, ResetLayoutIcon, SendBackIcon, TextBoxIcon, TrashIcon } from "../icons";
import { mediaUrl } from "../media";
import type { LayoutItem, QuizSettings, Slide } from "../types";
import type { Action, FreeLayoutActionId, SlideListActionId } from "./actions";
import { itemIndex, type ElementId } from "./elements";
import { addObject, arrangeTarget, clearSpot, wholeOnStage, followItem, frameOfTarget, NEW_TEXT_BOX, pictureFrame, placeTarget, removeObject, roomForObject, targetOf, withLayout, type Arrange } from "./layout-edits";
import { measureCanvas } from "./measure";
import { keptOnStage, nudgeFrame } from "./snapping";
import type { SlideList } from "./useSlideList";
import { draftStore, useDraftState } from "./useQuizEditor";

/** How far an arrow key moves the selected object, in stage pixels; with Alt, one. */
const NUDGE = 10;

/** The arrow keys and the way each moves an object. */
const ARROWS: [string, number, number][] = [
  ["ArrowLeft", -1, 0],
  ["ArrowRight", 1, 0],
  ["ArrowUp", 0, -1],
  ["ArrowDown", 0, 1],
];

/** The clipboard's actions, which take the selected picture or text box instead of the slide (`FreeLayout.clipboard`). */
type ClipboardActionId = Extract<SlideListActionId, "cut" | "copy" | "paste" | "duplicate">;

/**
 * A picture or text box copied or cut, for the draft it came from (its
 * picture is in that draft's media); none while the clipboard's newest
 * content is slides, which then paste.
 */
const copiedObjects = draftStore<LayoutItem>();

/** Whether the slide list has the focus, where the clipboard keys take slides. */
const inSlideList = () => document.activeElement?.closest(".thumbnails") != null;

export interface FreeLayout {
  /** Puts the picture `file` on the slide `id` as one of its layout's own, in its own shape, and selects it. */
  addPicture: (id: string, file: string) => void;
  actions: Record<FreeLayoutActionId, Action>;
  /**
   * The arrow keys, which move the selected object while one that can be
   * placed is selected (and leave the keys to the slide list otherwise).
   */
  keys: Action[];
  /**
   * Cut, copy and duplicate of the picture or text box selected on the
   * canvas, and paste of one copied last, over the slide list's (`slides`)
   * that take slides (and still do while the list has the focus).
   */
  clipboard: (slides: Record<ClipboardActionId, Action>) => Record<ClipboardActionId, Action>;
  /** Whether Paste puts a copied picture or text box on the slide now. */
  pastesObject: boolean;
}

export function useFreeLayout(list: SlideList, mediaRoot: string | null, settings: QuizSettings | null): FreeLayout {
  const { t } = useApp();
  const { slides, slide, selected, selectedSlides, element, update, setSelection } = list;
  const one = selected.length === 1 ? slide : null;
  const target = one ? targetOf(one, element) : null;
  const item = itemIndex(element);
  const latestSlides = useRef(slides);
  useEffect(() => {
    latestSlides.current = slides;
  });
  // Where the buzz bar or the joker strip comes over a question: the answers are kept clear of it.
  const band = one && settings ? editorBand(one, settings) : null;

  /**
   * Selects `part` of the slide `id` once a change made it (the list's
   * selection may still be of the slide before). A selection kept only by
   * place (none picked yet since the quiz opened) is of the slide shown.
   */
  const selectOn = (id: string, part: ElementId) =>
    setSelection((current) =>
      current.kind === "slides" && (current.id === id || (current.id === null && slides[current.index]?.id === id))
        ? { ...current, id, anchor: current.anchor ?? id, element: part }
        : current,
    );
  /**
   * Changes the slide `id` as one change by `change`, which says where the
   * object it placed is, and selects that object: where it is on the slide
   * as it is now (the change applies to the slide as it is when it lands).
   */
  const changeAndSelect = (id: string, change: (s: Slide) => { slide: Slide; item: number } | null) => {
    // The slides as they are now, not as they were when this began (a picture is added once its file loads).
    const now = latestSlides.current.find((s) => s.id === id);
    const made = now ? change(now) : null;
    if (!made) return;
    update([id], (s) => change(s)?.slide ?? s);
    selectOn(id, `item-${made.item}`);
  };
  const addPicture = (id: string, file: string) => {
    const drawn = measureCanvas();
    const place = (frame = pictureFrame(0, 0)) => changeAndSelect(id, (s) => addObject(s, { kind: "picture", file }, clearSpot(s, drawn, frame, band), drawn));
    const url = mediaRoot ? mediaUrl(mediaRoot, file) : null;
    if (!url) return place();
    // In its own shape: as large as the file is, in proportion.
    const image = new Image();
    image.onload = () => place(pictureFrame(image.naturalWidth, image.naturalHeight));
    image.onerror = () => place();
    image.src = url;
  };
  const arrange = (to: Arrange) => {
    if (!one || !target) return;
    const drawn = measureCanvas();
    // An object of the layout's own is selected by its place, which changed; a part by its name.
    if ("item" in target) changeAndSelect(one.id, (s) => arrangeTarget(s, target, to, drawn));
    else update([one.id], (s) => arrangeTarget(s, target, to, drawn)?.slide ?? s);
  };
  /** Whether the selected object is not at the front (or back) yet. */
  // A slide laid out by its type has nothing over or under another: arranging would only make it a free layout.
  const movable = (to: Arrange) => one !== null && one.layout !== undefined && target !== null && arrangeTarget(one, target, to)?.slide !== one;
  const nudge = (dx: number, dy: number) => {
    if (!one || !target) return;
    const drawn = measureCanvas();
    const frame = frameOfTarget(one, target, drawn, band);
    if (!frame) return;
    const answers = "part" in target && target.part === "answers";
    const nudged = keptOnStage(nudgeFrame(frame, dx, dy), wholeOnStage(target));
    const to = answers ? heldAboveBand(nudged, band) : nudged;
    // Held arrows on one object are one undo step.
    update([one.id], (s) => placeTarget(s, target, to, drawn, band), `layout.${"part" in target ? target.part : target.item}`);
  };

  // An object of the layout's own is selected by its place: when the layout changes under the selection (an undo,
  // a file taken off), the selection follows the object, or goes back to the slide when it is gone (`followItem`).
  const seen = useRef<{ id: string; layout: LayoutItem[] | undefined; element: ElementId } | null>(null);
  useEffect(() => {
    const before = seen.current;
    seen.current = one ? { id: one.id, layout: one.layout, element } : null;
    if (!before || !one || item === null || before.id !== one.id || before.element !== element || before.layout === one.layout) return;
    const to = followItem(before.layout ?? [], one.layout ?? [], item);
    if (to !== item) setSelection((current) => (current.kind === "slides" && current.id === one.id ? { ...current, element: to === null ? "slide" : `item-${to}` } : current));
  });

  const actions: Record<FreeLayoutActionId, Action> = {
    insertTextBox: {
      label: t("textBox"),
      icon: <TextBoxIcon />,
      disabled: !one || !roomForObject(one),
      note: one && !roomForObject(one) ? t(takesLayout(one.type) ? "layoutFull" : "layoutNotFree") : undefined,
      run: () => {
        if (!one) return;
        const drawn = measureCanvas();
        changeAndSelect(one.id, (s) => addObject(s, { kind: "text", text: "" }, clearSpot(s, drawn, NEW_TEXT_BOX, band), drawn));
      },
    },
    bringToFront: { label: t("bringToFront"), icon: <BringFrontIcon />, disabled: !movable("front"), run: () => arrange("front") },
    sendToBack: { label: t("sendToBack"), icon: <SendBackIcon />, disabled: !movable("back"), run: () => arrange("back") },
    resetLayout: {
      label: t("resetLayout"),
      icon: <ResetLayoutIcon />,
      disabled: !selectedSlides.some((s) => s.layout),
      // It takes the layout's own pictures and text boxes with it, and says so.
      note: !selectedSlides.some((s) => s.layout)
        ? t("resetLayoutNone")
        : selectedSlides.some((s) => s.layout?.some((object) => object.kind !== "part"))
          ? t("resetLayoutObjects")
          : undefined,
      run: () => {
        update(selected, (s) => withLayout(s, null));
        if (one) selectOn(one.id, "slide");
      },
    },
    removeObject: {
      label: t("remove"),
      icon: <TrashIcon />,
      keys: item !== null && one ? ["Delete", "Backspace"] : undefined,
      disabled: item === null || !one,
      run: () => {
        if (!one || item === null) return;
        update([one.id], (s) => removeObject(s, item));
        selectOn(one.id, "slide");
      },
    },
  };
  const keys: Action[] = ARROWS.flatMap(([key, x, y]) => [
    { label: "", keys: target ? [key] : undefined, repeats: true, run: () => nudge(x * NUDGE, y * NUDGE) },
    { label: "", keys: target ? [`Alt+${key}`] : undefined, repeats: true, run: () => nudge(x, y) },
  ]);

  const [copied, setCopied] = useDraftState(copiedObjects, list.draftId);
  const object = one && item !== null ? one.layout?.[item] : undefined;
  const ownObject = object && object.kind !== "part" ? object : null;
  /** Puts a copy of `copy` on the selected slide, over the rest (set off from one at its place), and selects it. */
  const pasteOn = (copy: LayoutItem) => {
    if (!one || copy.kind === "part") return;
    const content = copy.kind === "text" ? { kind: "text" as const, text: copy.text, style: copy.style } : { kind: "picture" as const, file: copy.file };
    const drawn = measureCanvas();
    changeAndSelect(one.id, (s) => addObject(s, content, frameOf(copy), drawn));
  };
  const pastesObject = copied !== null && one !== null && roomForObject(one);
  /** `object`'s action while the canvas has the focus, the list's `slides` one while the list has it. */
  const either = (slides: Action, object: Action): Action => ({ ...object, run: () => (inSlideList() ? slides.run() : object.run()) });
  const clipboard = (list: Record<ClipboardActionId, Action>): Record<ClipboardActionId, Action> => ({
    cut: ownObject
      ? either(list.cut, {
          ...list.cut,
          label: t("cutObject"),
          disabled: false,
          run: () => {
            setCopied(ownObject);
            actions.removeObject.run();
          },
        })
      : { ...list.cut, run: () => (setCopied(null), list.cut.run()) },
    copy: ownObject
      ? either(list.copy, { ...list.copy, label: t("copyObject"), disabled: false, run: () => setCopied(ownObject) })
      : { ...list.copy, run: () => (setCopied(null), list.copy.run()) },
    // Where no object can go (a ranking, several slides, a full layout), Paste takes the slides copied before it.
    paste: pastesObject && copied ? either(list.paste, { ...list.paste, label: t("pasteObject"), disabled: false, run: () => pasteOn(copied) }) : list.paste,
    duplicate: ownObject && one ? either(list.duplicate, { ...list.duplicate, label: t("duplicateObject"), disabled: !roomForObject(one), run: () => pasteOn(ownObject) }) : list.duplicate,
  });

  return { addPicture, actions, keys, clipboard, pastesObject };
}
