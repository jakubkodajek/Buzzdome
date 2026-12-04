// The quiz's slides in the editor as a list: which are selected and the
// part of the one on the canvas, and what is done with them in order:
// the clipboard, moving them, going from one to the next.

import type { Dispatch, SetStateAction } from "react";
import { useApp } from "../app-context";
import { ArrowDownIcon, ArrowUpIcon, CopyIcon, CutIcon, DuplicateIcon, PasteIcon, TrashIcon } from "../icons";
import type { Quiz, Slide } from "../types";
import type { Action, SlideListActionId } from "./actions";
import { hasElement, type ElementId } from "./elements";
import type { FixedItem } from "./fixed-items";
import { FIRST, insertSlides, moveByOne, positions, removeSlides, selectAll, selectedIds, selectIds, selectOne, type Selection } from "./selection";
import { heldIn } from "./draft-session";
import { withFreshIds } from "./slides";
import { draftStore, openDraftId, useDraftState, type QuizEditor } from "./useQuizEditor";

// Kept while the editor is not shown (a test run, the Director), so it opens again where it was left.
const selections = draftStore<Selection>();
const clipboards = draftStore<Slide[]>();

export interface SlideList {
  slides: Slide[];
  selection: Selection;
  setSelection: Dispatch<SetStateAction<Selection>>;
  /** The fixed item selected in place of a slide (the welcome screen, the registration), else null. */
  fixed: FixedItem | null;
  /** The place of the slide on the canvas; -1 without slides or while a fixed item is selected. */
  index: number;
  /** The slide on the canvas. */
  slide: Slide | null;
  /** The ids of the selected slides. */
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
  /** Inserts slides at `at` as one change and selects them. */
  insert: (inserted: Slide[], at: number) => void;
  actions: Record<SlideListActionId, Action>;
}

export function useSlideList(editor: QuizEditor, quiz: Quiz | null): SlideList {
  const { t } = useApp();
  const draftId = openDraftId(editor);
  const [held, hold] = useDraftState(selections, draftId);
  const selection = held ?? FIRST;
  const setSelection: Dispatch<SetStateAction<Selection>> = (next) =>
    hold(typeof next === "function" ? next(heldIn(selections.get(), draftId) ?? FIRST) : next);
  // Slides keep their media by name, which another quiz does not have.
  const [clipboard, setClipboard] = useDraftState(clipboards, draftId);
  const slides = quiz?.slides ?? [];
  const fixed = selection.fixed;
  const found = selection.id === null ? -1 : slides.findIndex((s) => s.id === selection.id);
  const index = slides.length === 0 || fixed !== null ? -1 : found >= 0 ? found : Math.min(selection.index, slides.length - 1);
  const slide: Slide | null = slides[index] ?? null;
  const selected = selectedIds(selection, slides);
  const selectedSlides = slide ? [slide, ...slides.filter((s) => s !== slide && selected.includes(s.id))] : [];
  const element: ElementId = slide && selected.length <= 1 && hasElement(slide, selection.element) ? selection.element : "slide";

  const select = (i: number, part: ElementId = "slide") => setSelection(selectOne(slides, i, part));
  const update = (ids: string[], change: (s: Slide) => Slide, field?: string) =>
    editor.edit(
      ids.length === 1 ? { type: "updateSlide", id: ids[0], update: change } : { type: "batch", edits: ids.map((id) => ({ type: "updateSlide", id, update: change })) },
      field === undefined ? undefined : `${ids.join(",")}:${field}`,
    );
  const insert = (inserted: Slide[], at: number) => {
    editor.edit(insertSlides(inserted, at));
    setSelection(selectIds(inserted.map((s) => s.id), at));
  };
  /** Removes the selected slides as one change; the slide after them is selected. */
  const removeSelected = () => {
    editor.edit(removeSlides(positions(slides, selected)));
    setSelection(selectOne(slides, positions(slides, selected)[0] ?? index));
  };

  const noSlide = slide === null;
  const inOrder = slides.filter((s) => selected.includes(s.id));
  const moveUp = moveByOne(slides, selected, -1);
  const moveDown = moveByOne(slides, selected, 1);
  const actions: Record<SlideListActionId, Action> = {
    cut: {
      label: t("cut"),
      icon: <CutIcon />,
      keys: ["Ctrl+X"],
      disabled: noSlide,
      run: () => {
        setClipboard(inOrder);
        removeSelected();
      },
    },
    copy: { label: t("copy"), icon: <CopyIcon />, keys: ["Ctrl+C"], disabled: noSlide, run: () => setClipboard(inOrder) },
    paste: {
      label: t("paste"),
      icon: <PasteIcon />,
      keys: ["Ctrl+V"],
      disabled: !quiz || !clipboard,
      run: () => quiz && clipboard && insert(withFreshIds(quiz, clipboard), index + 1),
    },
    delete: {
      label: t("deleteSlide"),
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
      run: () => quiz && insert(withFreshIds(quiz, inOrder), Math.max(...positions(slides, selected)) + 1),
    },
    moveUp: { label: t("moveUp"), icon: <ArrowUpIcon />, keys: ["Ctrl+ArrowUp"], disabled: moveUp === null, run: () => moveUp && editor.edit(moveUp) },
    moveDown: { label: t("moveDown"), icon: <ArrowDownIcon />, keys: ["Ctrl+ArrowDown"], disabled: moveDown === null, run: () => moveDown && editor.edit(moveDown) },
    selectAll: {
      label: t("selectAllSlides"),
      keys: ["Ctrl+A"],
      disabled: noSlide || slides.length < 2 || selected.length === slides.length,
      run: () => setSelection(selectAll(selection, slides, index)),
    },
    previous: { label: t("previousSlide"), keys: ["ArrowUp", "ArrowLeft", "PageUp"], repeats: true, disabled: index <= 0, run: () => select(index - 1) },
    next: {
      label: t("nextSlide"),
      keys: ["ArrowDown", "ArrowRight", "PageDown"],
      repeats: true,
      disabled: index >= slides.length - 1,
      run: () => select(index + 1),
    },
    first: { label: t("firstSlide"), keys: ["Home"], disabled: index <= 0, run: () => select(0) },
    last: { label: t("lastSlide"), keys: ["End"], disabled: index >= slides.length - 1, run: () => select(slides.length - 1) },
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
    selectPart: (part) => setSelection(selectOne(slides, index, part)),
    update,
    insert,
    actions,
  };
}
