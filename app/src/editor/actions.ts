// What the editor can do, in one place: the ribbon, the context menus and
// the keyboard all run the same actions.

import { useEffect, type ReactNode } from "react";
import { useLatest } from "../hooks";
import { isFieldTarget, keyCombo } from "../keyboard";

export interface Action {
  label: string;
  icon?: ReactNode;
  /** Key combinations as `keyCombo` writes them, e.g. "Ctrl+S"; the first is shown. */
  keys?: string[];
  /** The keys work while typing in a field too. */
  inFields?: boolean;
  /** Holding the keys down repeats the action. */
  repeats?: boolean;
  /**
   * It takes the quiz as it is (Save, a test run): its keys pressed in a
   * field first apply what is typed there, as leaving the field does, and
   * the action then runs as it is once that change is in.
   */
  appliesField?: boolean;
  disabled?: boolean;
  /** Said in its tooltip in place of its label: why it is off, or that there is nothing to do. */
  note?: string;
  /** A setting that is switched on. */
  checked?: boolean;
  run: () => void;
}

/** What is done with the slides as a list (`useSlideList`). */
export type SlideListActionId = "cut" | "copy" | "paste" | "delete" | "duplicate" | "moveUp" | "moveDown" | "selectAll" | "previous" | "next" | "first" | "last";

/** What is done with the slides' media (`useSlideMedia`). */
export type SlideMediaActionId =
  | "insertPicture"
  | "insertVideo"
  | "insertSound"
  | "insertBackground"
  | "changeMedia"
  | "removeMedia"
  | "trimSound"
  | "trimVideo"
  | "normalizeSound"
  | "normalizeAll"
  | "toggleBackground"
  | "removeBackground";

/** What is done with the free layout of a slide (`useFreeLayout`). */
export type FreeLayoutActionId = "insertTextBox" | "bringToFront" | "sendToBack" | "resetLayout" | "removeObject";

export type ActionId =
  | "file"
  | "newQuiz"
  | "openQuiz"
  | "save"
  | "saveAs"
  | "closeQuiz"
  | "exit"
  | "undo"
  | "redo"
  | SlideListActionId
  | "edit"
  | "newSlide"
  | "addQuestion"
  | SlideMediaActionId
  | FreeLayoutActionId
  | "graphical"
  | "table"
  | "categories"
  | "saveAsCategory"
  | "properties"
  | "aiPanel"
  | "findProperty"
  | "importSheet"
  | "sheetTemplate"
  | "exportSheet"
  | "notes"
  | "testRun"
  | "testRunHere"
  | "quizSettings";

export type Actions = Record<ActionId, Action>;

const KEY_SYMBOLS: Record<string, string> = { ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Escape: "Esc" };

/** How an action's first key combination is shown in menus and tooltips. */
export function shortcutLabel(action: Pick<Action, "keys">): string | undefined {
  return action.keys?.[0].replace(/Arrow(Up|Down|Left|Right)|Escape/, (key) => KEY_SYMBOLS[key]);
}

/** The action's label (or its note) with its keys, for a tooltip. */
export function tooltip(action: Pick<Action, "label" | "keys" | "note">): string {
  const keys = shortcutLabel(action);
  const text = action.note ?? action.label;
  return keys ? `${text} (${keys})` : text;
}

/** The actions with `note` on those of `ids` that are off, saying why; the others as they are. */
export function withNote<Id extends string>(actions: Record<Id, Action>, ids: readonly NoInfer<Id>[], note: string): Record<Id, Action> {
  const noted = { ...actions };
  for (const id of ids) if (noted[id].disabled) noted[id] = { ...noted[id], note };
  return noted;
}

/**
 * What a button that runs `action` takes: its tooltip, and off while the
 * action is, yet still focusable, so a click that turns it off (Save,
 * Undo of the last step) leaves the focus on it.
 */
export function actionButton(action: Action) {
  return { title: tooltip(action), "aria-disabled": action.disabled || undefined, onClick: action.disabled ? undefined : action.run };
}

/** The keys that delete what is selected. */
const DELETE_KEYS = new Set(["Delete", "Backspace"]);

/**
 * Where Delete and Backspace belong to the control used last (a switch, an
 * answer's toggle, a menu item, a property, a table cell, the AI panel), so they never
 * delete a slide. A clicked ribbon button keeps the focus (WebView2), yet
 * they still delete the selection after it, as in an office ribbon.
 */
const OWNS_DELETE = "[role=switch], .answer-toggles, [role^=menuitem], .properties-panel, .slide-table, .ai-panel";

/**
 * Whether the key `combo` pressed on `target` is the target's own: a field
 * keeps its keys, a focused button its Enter, and a control used last its
 * Delete and Backspace.
 */
export function keyBelongsTo(target: EventTarget | null, combo: string): boolean {
  if (isFieldTarget(target)) return true;
  if (combo === "Enter") return target instanceof HTMLButtonElement;
  return DELETE_KEYS.has(combo) && target instanceof Element && target.closest(OWNS_DELETE) !== null;
}

/** The keys that undo and redo. */
const UNDO_KEYS = new Set(["Ctrl+Z", "Ctrl+Y", "Ctrl+Shift+Z"]);

/**
 * Fields that are not part of the quiz (a message to the AI, a property
 * search, an AI app's settings) and so keep their own undo: Ctrl+Z typed
 * there fixes the text, never undoes the quiz unseen.
 */
const OWNS_UNDO = "[data-own-undo]";

/**
 * Whether the key `combo` pressed on `target` is the target's alone, even
 * for an action that works in fields (`Action.inFields`): undo and redo in
 * a field that is not part of the quiz.
 */
export function keyOwnedBy(target: EventTarget | null, combo: string): boolean {
  return UNDO_KEYS.has(combo) && isFieldTarget(target) && target instanceof Element && target.closest(OWNS_UNDO) !== null;
}

/** Runs the action whose keys are pressed. */
export function useActionKeys(actions: Action[]) {
  const latest = useLatest(actions);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const combo = keyCombo(event);
      if (keyOwnedBy(event.target, combo)) return;
      const typing = keyBelongsTo(event.target, combo);
      const action = latest.current.find((a) => a.keys?.includes(combo) && (a.inFields || !typing));
      if (!action) return;
      event.preventDefault();
      if (!action.repeats && event.repeat) return;
      const field = event.target;
      if (action.appliesField && isFieldTarget(field) && field instanceof HTMLElement) {
        // Leaving the field applies its text; once that change is drawn, the action as it is then runs (Save no longer off as saved).
        field.blur();
        setTimeout(() => {
          const now = latest.current.find((a) => a.keys?.includes(combo));
          if (now && !now.disabled) now.run();
          if (field.isConnected) field.focus();
        });
        return;
      }
      if (!action.disabled) action.run();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [latest]);
}
