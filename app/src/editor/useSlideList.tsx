// The quiz's slides in the editor as a list: which are selected and the
// part of the one on the canvas, and what is done with them in order:
// the clipboard, moving them, going from one to the next.

import type { Dispatch, SetStateAction } from "react";
import { useApp } from "../app-context";
import { ArrowDownIcon, ArrowUpIcon, CopyIcon, CutIcon, DuplicateIcon, PasteIcon, TrashIcon } from "../icons";
import type { Quiz, Slide } from "../types";
import type { Action, SlideListActionId } from "./actions";
import type { ElementId } from "./elements";
import type { FixedItem } from "./fixed-items";
import {
  afterLast,
  asShown,
  FIRST,
  firstItem,
  insertSlides,
  lastItem,
  moveByOne,
  positions,
  removeSlides,
  resolveSelection,
  selectAll,
  selectIds,
  selectOne,
  selectPartOf,
  step,
  type Selection,
} from "./selection";
import { heldIn } from "./draft-session";
import { withFreshIds } from "./slides";
import { copiedObjects } from "./useFreeLayout";
import { draftStore, openDraftId, useDraftState, type QuizEditor } from "./useQuizEditor";

// Kept while the editor is not shown (a test run, the Director), so it opens again where it was left.
const selections = draftStore<Selection>();
const clipboards = draftStore<Slide[]>();

export interface SlideList {
  slides: Slide[];
  selection: Selection;
  setSelection: Dispatch<SetStateAction<Selection>>;
  /** The fixed item selected in place of a slide (the welcome screen, the registration) where the list shows them, else null. */
  fixed: FixedItem | null;
  /** The place of the slide on the canvas; -1 without slides or while a fixed item is shown. */
  index: number;
  /** The slide on the canvas. */
  slide: Slide | null;
  /** The ids of the selected slides, the one on the canvas among them. */
  selected: string[];
  /** The selected slides, the one on the canvas first. */
  selectedSlides: Slide[];
  /** The selected part of the slide on the canvas; the slide when several are selected. */
  element: ElementId;
  /** Selects the slide at `i`, or `part` of it. */
  select: (i: number, part?: ElementId) => void;
  /** Selects a part of the slide on the canvas, which leaves only that slide selected. */
  selectPart: (part: ElementId) => void;
  /** Changes the slides `ids` as one undo step; quick changes to one `field` of them merge. */
  update: (ids: string[], change: (s: Slide) => Slide, field?: string) => void;
  /** Inserts slides at `at` as one change and selects them; whether they were inserted (`QuizEditor.edit`). */
  insert: (inserted: Slide[], at: number) => boolean;
  actions: Record<SlideListActionId, Action>;
  /** The open draft, which owns the clipboards (`useDraftState`). */
  draftId: string | null;
}

/** The quiz's slides as a list; `fixedShown` while the list shows the fixed items above them (the graphical view). */
export function useSlideList(editor: QuizEditor, quiz: Quiz | null, fixedShown: boolean): SlideList {
  const { t } = useApp();
  const draftId = openDraftId(editor);
  const [held, hold] = useDraftState(selections, draftId);
  const slides = quiz?.slides ?? [];
  // A fixed item's selection kept from the graphical view is the slide at its place elsewhere.
  const selection = asShown(held ?? FIRST, slides, fixedShown);
  const setSelection: Dispatch<SetStateAction<Selection>> = (next) =>
    hold(typeof next === "function" ? next(asShown(heldIn(selections.get(), draftId) ?? FIRST, slides, fixedShown)) : next);
  // Slides keep their media by name, which another quiz does not have.
  const [clipboard, setClipboard] = useDraftState(clipboards, draftId);
  const { fixed, index, slide, selected, selectedSlides, element } = resolveSelection(selection, slides, fixedShown);

  const select = (i: number, part: ElementId = "slide") => setSelection(selectOne(slides, i, part));
  const update = (ids: string[], change: (s: Slide) => Slide, field?: string) =>
    editor.edit(
      ids.length === 1 ? { type: "updateSlide", id: ids[0], update: change } : { type: "batch", edits: ids.map((id) => ({ type: "updateSlide", id, update: change })) },
      field === undefined ? undefined : `${ids.join(",")}:${field}`,
    );
  const insert = (inserted: Slide[], at: number) => {
    if (!editor.edit(insertSlides(inserted, at))) return false;
    setSelection(selectIds(inserted.map((s) => s.id), at));
    return true;
  };
  /** Removes the selected slides as one change; the slide after them is selected. */
  const removeSelected = () => {
    if (selected.length === 0) return;
    editor.edit(removeSlides(positions(slides, selected)));
    setSelection(selectOne(slides, positions(slides, selected)[0] ?? index));
  };

  /** Puts `copied` on the clipboard, newer than a picture or text box copied before, so Paste takes them. */
  const copySlides = (copied: Slide[]) => {
    setClipboard(copied);
    copiedObjects.set({ draftId, value: null });
  };
  const noSlide = selected.length === 0;
  const inOrder = slides.filter((s) => selected.includes(s.id));
  const moveUp = moveByOne(slides, selected, -1);
  const moveDown = moveByOne(slides, selected, 1);
  // Through the list in its order: the fixed items (where shown), then the slides.
  const previous = step(selection, slides, -1, fixedShown);
  const next = step(selection, slides, 1, fixedShown);
  const first = firstItem(selection, slides, fixedShown);
  const last = lastItem(selection, slides, fixedShown);
  const actions: Record<SlideListActionId, Action> = {
    // While a part of the slide is selected, the clipboard still takes whole slides and says so.
    cut: {
      label: t(element === "slide" ? "cut" : "cutSlide"),
      icon: <CutIcon />,
      keys: ["Ctrl+X"],
      disabled: noSlide,
      run: () => {
        if (inOrder.length === 0) return;
        copySlides(inOrder);
        removeSelected();
      },
    },
    copy: { label: t(element === "slide" ? "copy" : "copySlide"), icon: <CopyIcon />, keys: ["Ctrl+C"], disabled: noSlide, run: () => inOrder.length > 0 && copySlides(inOrder) },
    paste: {
      label: t(element === "slide" ? "paste" : "pasteSlide"),
      icon: <PasteIcon />,
      keys: ["Ctrl+V"],
      disabled: !quiz || !clipboard,
      run: () => quiz && clipboard && insert(withFreshIds(quiz, clipboard), index + 1),
    },
    delete: {
      // While a part of the slide is selected, it says that it deletes the whole slide.
      label: t(element === "slide" ? "deleteSlide" : "deleteWholeSlide"),
      icon: <TrashIcon />,
      // Delete removes what is selected: the slides only while no part of one is (a picture, video or sound goes by itself).
      keys: element === "slide" ? ["Delete", "Backspace"] : undefined,
      disabled: noSlide,
      run: removeSelected,
    },
    duplicate: {
      label: t("duplicate"),
      icon: <DuplicateIcon />,
      keys: ["Ctrl+D"],
      disabled: noSlide,
      // The copies go after the last selected slide.
      run: () => {
        const at = afterLast(slides, selected);
        if (quiz && at !== null) insert(withFreshIds(quiz, inOrder), at);
      },
    },
    moveUp: { label: t("moveUp"), icon: <ArrowUpIcon />, keys: ["Ctrl+ArrowUp"], disabled: moveUp === null, run: () => moveUp && editor.edit(moveUp) },
    moveDown: { label: t("moveDown"), icon: <ArrowDownIcon />, keys: ["Ctrl+ArrowDown"], disabled: moveDown === null, run: () => moveDown && editor.edit(moveDown) },
    selectAll: {
      label: t("selectAllSlides"),
      keys: ["Ctrl+A"],
      disabled: noSlide || slides.length < 2 || selected.length === slides.length,
      run: () => setSelection(selectAll(selection, slides, index)),
    },
    previous: { label: t("previousSlide"), keys: ["ArrowUp", "ArrowLeft", "PageUp"], repeats: true, disabled: previous === null, run: () => previous && setSelection(previous) },
    next: { label: t("nextSlide"), keys: ["ArrowDown", "ArrowRight", "PageDown"], repeats: true, disabled: next === null, run: () => next && setSelection(next) },
    first: { label: t("firstSlide"), keys: ["Home"], disabled: first === null, run: () => first && setSelection(first) },
    last: { label: t("lastSlide"), keys: ["End"], disabled: last === null, run: () => last && setSelection(last) },
  };

  return {
    slides,
    selection,
    setSelection,
    fixed,
    index,
    slide,
    selected,
    selectedSlides,
    element,
    select,
    selectPart: (part) => setSelection(selectPartOf(selection, slides, index, part)),
    update,
    insert,
    actions,
    draftId,
  };
}
