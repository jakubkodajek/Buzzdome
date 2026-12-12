// The editor's context menus: what a right click on a thumbnail, the
// slide list, a part of the slide on the canvas or a category offers. They
// list the actions the ribbon and the keys run (actions.ts).

import type { Translate } from "../i18n";
import { isCorrect } from "../quiz";
import type { Slide } from "../types";
import type { Action, Actions } from "./actions";
import { answerIndex, isMediaElement, itemIndex, type ElementId } from "./elements";
import { toggleCorrect } from "./slides";
import type { CategoryActions } from "./useCategories";
import type { SlideList } from "./useSlideList";

export type MenuTarget = { kind: "thumbnail" } | { kind: "list" } | { kind: "canvas"; element: ElementId } | { kind: "category" };

export type MenuItem = Action | "separator";

export interface MenuContext {
  actions: Actions;
  /** The slide list's own actions, which take slides whatever the canvas has selected. */
  slideActions: SlideList["actions"];
  /** Whether Paste puts a copied picture or text box on the slide (`FreeLayout.pastesObject`). */
  pastesObject: boolean;
  categoryActions: CategoryActions;
  /** The slide on the canvas. */
  slide: Slide | null;
  update: SlideList["update"];
  /** Opens the gallery of new slides at a point. */
  openGallery: (x: number, y: number) => void;
}

/** Leaves out what cannot be done now, where a menu offers only what can. */
const available = (actions: Action[]) => actions.filter((action) => !action.disabled);

/** What a right click on `target`, at (`x`, `y`), offers. */
export function menuItems(t: Translate, target: MenuTarget, x: number, y: number, context: MenuContext): MenuItem[] {
  const { actions, slideActions, slide } = context;
  if (target.kind === "category") {
    const c = context.categoryActions;
    return [c.newCategory, c.deleteCategory, c.reapplyCategory, "separator", c.categoryBackground, ...available([c.toggleCategoryBackground, c.removeCategoryBackground])];
  }
  const galleryHere = { ...actions.newSlide, run: () => context.openGallery(x, y) };
  if (target.kind === "list") return [slideActions.paste, galleryHere, actions.addQuestion];
  if (target.kind === "thumbnail") {
    return [
      slideActions.cut,
      slideActions.copy,
      slideActions.paste,
      actions.selectAll,
      "separator",
      galleryHere,
      actions.addQuestion,
      slideActions.duplicate,
      actions.delete,
      "separator",
      actions.moveUp,
      actions.moveDown,
      "separator",
      actions.edit,
      actions.testRunHere,
    ];
  }
  const answer = answerIndex(target.element);
  const items: MenuItem[] = [actions.edit];
  if (answer !== null && slide?.type === "question") {
    items.push({
      label: t("correctAnswer"),
      checked: isCorrect(slide, answer),
      disabled: toggleCorrect(slide, answer) === slide,
      run: () => context.update([slide.id], (s) => (s.type === "question" ? toggleCorrect(s, answer) : s)),
    });
  }
  if (isMediaElement(target.element)) items.push(actions.changeMedia, actions.removeMedia);
  if (target.element === "sound") items.push("separator", actions.trimSound, actions.normalizeSound);
  if (target.element === "video") items.push("separator", actions.trimVideo);
  if (target.element === "slide") items.push("separator", actions.insertBackground, ...available([actions.toggleBackground, actions.removeBackground]));
  // An object of the slide's free layout: taken off by itself; a part or an object arranged; the layout given up.
  if (itemIndex(target.element) !== null) items.push(actions.removeObject);
  const layout = available([actions.bringToFront, actions.sendToBack, actions.resetLayout]);
  if (layout.length > 0) items.push("separator", ...layout);
  // On a picture or text box of the layout's own, the clipboard takes it (`FreeLayout.clipboard`); on another part of the
  // slide it still takes the whole slide, and says so, unless what it pastes is such an object.
  const clipboard =
    target.element === "slide"
      ? [actions.cut, actions.copy, actions.paste]
      : itemIndex(target.element) !== null
        ? [actions.cut, actions.copy, actions.paste, actions.duplicate]
        : [
            { ...actions.cut, label: t("cutSlide") },
            { ...actions.copy, label: t("copySlide") },
            context.pastesObject ? actions.paste : { ...actions.paste, label: t("pasteSlide") },
          ];
  return [...items, "separator", ...clipboard];
}
