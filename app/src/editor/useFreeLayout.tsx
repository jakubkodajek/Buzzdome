// Placing what a slide shows anywhere on it (its free layout, layout-edits.ts):
// text boxes and further pictures added, an object brought to the front or
// sent to the back, nudged with the arrow keys or removed, and the slide
// given back its own layout. Moving and resizing with the pointer is the
// design area's (DesignArea.tsx).

import { useApp } from "../app-context";
import { BringFrontIcon, ResetLayoutIcon, SendBackIcon, TextBoxIcon, TrashIcon } from "../icons";
import { mediaUrl } from "../media";
import type { Slide } from "../types";
import type { Action, FreeLayoutActionId } from "./actions";
import { itemIndex, type ElementId } from "./elements";
import { addObject, arrangeTarget, frameOfTarget, NEW_TEXT_BOX, pictureFrame, placeTarget, removeObject, roomForObject, targetOf, withLayout, type Arrange } from "./layout-edits";
import { measureCanvas } from "./measure";
import { nudgeFrame } from "./snapping";
import type { SlideList } from "./useSlideList";

/** How far an arrow key moves the selected object, in stage pixels; with Alt, one. */
const NUDGE = 10;

/** The arrow keys and the way each moves an object. */
const ARROWS: [string, number, number][] = [
  ["ArrowLeft", -1, 0],
  ["ArrowRight", 1, 0],
  ["ArrowUp", 0, -1],
  ["ArrowDown", 0, 1],
];

export interface FreeLayout {
  /** Puts the picture `file` on the slide `id` as one of its layout's own, in its own shape, and selects it. */
  addPicture: (id: string, file: string) => void;
  actions: Record<FreeLayoutActionId, Action>;
  /**
   * The arrow keys, which move the selected object while one that can be
   * placed is selected (and leave the keys to the slide list otherwise).
   */
  keys: Action[];
}

export function useFreeLayout(list: SlideList, mediaRoot: string | null): FreeLayout {
  const { t } = useApp();
  const { slides, slide, selected, selectedSlides, element, update, setSelection } = list;
  const one = selected.length === 1 ? slide : null;
  const target = one ? targetOf(one, element) : null;
  const item = itemIndex(element);

  /** Selects `part` of the slide `id` once a change made it (the list's selection may still be of the slide before). */
  const selectOn = (id: string, part: ElementId) =>
    setSelection((current) => (current.kind === "slides" && current.id === id ? { ...current, element: part } : current));
  /**
   * Changes the slide `id` as one change by `change`, which says where the
   * object it placed is, and selects that object: where it is on the slide
   * as it is now (the change applies to the slide as it is when it lands).
   */
  const changeAndSelect = (id: string, change: (s: Slide) => { slide: Slide; item: number } | null) => {
    const now = slides.find((s) => s.id === id);
    const made = now ? change(now) : null;
    if (!made) return;
    update([id], (s) => change(s)?.slide ?? s);
    selectOn(id, `item-${made.item}`);
  };
  const addPicture = (id: string, file: string) => {
    const drawn = measureCanvas();
    const place = (frame = pictureFrame(0, 0)) => changeAndSelect(id, (s) => addObject(s, { kind: "picture", file }, frame, drawn));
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
  const movable = (to: Arrange) => one !== null && target !== null && arrangeTarget(one, target, to)?.slide !== one;
  const nudge = (dx: number, dy: number) => {
    if (!one || !target) return;
    const drawn = measureCanvas();
    const frame = frameOfTarget(one, target, drawn);
    // Held arrows on one object are one undo step.
    if (frame) update([one.id], (s) => placeTarget(s, target, nudgeFrame(frame, dx, dy), drawn), `layout.${"part" in target ? target.part : target.item}`);
  };

  const actions: Record<FreeLayoutActionId, Action> = {
    insertTextBox: {
      label: t("textBox"),
      icon: <TextBoxIcon />,
      disabled: !one || !roomForObject(one),
      note: one && !roomForObject(one) ? t("layoutFull") : undefined,
      run: () => one && changeAndSelect(one.id, (s) => addObject(s, { kind: "text", text: "" }, NEW_TEXT_BOX, measureCanvas())),
    },
    bringToFront: { label: t("bringToFront"), icon: <BringFrontIcon />, disabled: !movable("front"), run: () => arrange("front") },
    sendToBack: { label: t("sendToBack"), icon: <SendBackIcon />, disabled: !movable("back"), run: () => arrange("back") },
    resetLayout: {
      label: t("resetLayout"),
      icon: <ResetLayoutIcon />,
      disabled: !selectedSlides.some((s) => s.layout),
      note: selectedSlides.some((s) => s.layout) ? undefined : t("resetLayoutNone"),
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

  return { addPicture, actions, keys };
}
