// Saving the editor's draft, as Save, the save before another quiz takes
// its place and the save when the app is closed all do: over its quiz file
// unless that file changed on disk since the draft was opened from it
// (`AppError::QuizFileChanged`), in which case the quizmaster chooses.

import type { ChangedChoice } from "../confirm";
import { isAppError } from "../messages";
import type { Picker, Quiz, SavedDraft } from "../types";

/** What saving the draft uses: the backend's save and the question; a test stands in for them. */
export interface SaveDraftDeps {
  editorSave: (draft: string, quiz: Quiz, saveAs: boolean, overwrite: boolean, picker: Picker) => Promise<SavedDraft | null>;
  /** Asks what to do with the quiz file `name` that changed since it was opened (`confirmChanged`). */
  confirmChanged: (name: string) => Promise<ChangedChoice>;
}

/**
 * Saves `quiz`, the draft `draftId`'s, over its quiz file unless `saveAs`,
 * else where the quizmaster picks. When the file changed on disk since the
 * draft was opened from it, asks once: Save as picks another file,
 * Overwrite writes over it, Cancel saves nothing. Null when nothing was
 * saved (a cancelled question or file picker); any other failure is thrown
 * as it is.
 */
export async function saveDraft(deps: SaveDraftDeps, draftId: string, quiz: Quiz, saveAs: boolean, picker: Picker): Promise<SavedDraft | null> {
  try {
    return await deps.editorSave(draftId, quiz, saveAs, false, picker);
  } catch (error) {
    if (!isAppError(error) || error.code !== "quizFileChanged") throw error;
    const choice = await deps.confirmChanged(error.name);
    if (choice === "cancel") return null;
    // Save as is never refused so (the save dialog asks about replacing), so this asks no more.
    return deps.editorSave(draftId, quiz, choice === "saveAs", choice === "overwrite", picker);
  }
}
