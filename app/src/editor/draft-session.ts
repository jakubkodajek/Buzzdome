// The editor's side of the backend's draft (`editor.rs`): every call on it
// in order (`DraftQueue`), one file operation at a time, and every change
// written, tried again while writing fails, until it is.

import type { api } from "../api";
import { isAppError } from "../messages";
import type { Checked, EditorDraft, Quiz } from "../types";
import { DraftQueue } from "./draft-queue";

/** The backend's draft commands; a test stands in for them. */
export type DraftApi = Pick<
  typeof api,
  | "editorLoad"
  | "editorNew"
  | "editorOpen"
  | "editorClose"
  | "editorUpdate"
  | "editorPending"
  | "editorSave"
  | "editorAddMedia"
  | "editorImportSheet"
  | "editorExportSheet"
  | "editorTestRun"
>;

/** What the editor does with its file, one at a time. */
export type DraftOperation = "new" | "open" | "close" | "save" | "media" | "import" | "export" | "testRun";

export interface DraftStatus {
  /** The file operation under way; no other starts meanwhile. */
  busy: DraftOperation | null;
  /** Why the latest change is not in the draft (an `AppError`), while writing it fails; null once it is written. */
  notWritten: unknown;
}

/** What `exclusive` gives when another file operation is under way: the operation did not run. */
export const BUSY = Symbol("busy");

/** How long a change that could not be written waits before it is tried again. */
export const RETRY_AFTER_MS = 2000;

interface Write {
  draft: string;
  quiz: Quiz;
  unsaved: boolean;
  /** Numbers the write; a later one has a higher number (`editor_pending`). */
  edit: number;
  checked: (checked: Checked) => void;
}

/**
 * The backend refused a write for a draft that is not its current one:
 * another replaced it, or none is open (`AppError::DraftChanged`, `NoDraft`).
 */
function isRefused(error: unknown): boolean {
  return isAppError(error) && (error.code === "draftChanged" || error.code === "noDraft");
}

/** A value kept for the draft it was set in (`useDraftState`). */
export interface DraftHeld<T> {
  draftId: string | null;
  value: T | null;
}

/** What `held` gives in the draft `draftId`: nothing once another draft is open. */
export function heldIn<T>(held: DraftHeld<T>, draftId: string | null): T | null {
  return held.draftId === draftId ? held.value : null;
}

export class DraftSession {
  private readonly api: DraftApi;
  private readonly retryAfterMs: number;
  private readonly queue: DraftQueue<Write>;
  private status: DraftStatus = { busy: null, notWritten: null };
  private readonly listeners = new Set<() => void>();
  /** The last change given; the draft has it once a write of it (or of a later one) works. */
  private latest: Write | null = null;
  /** The latest write the backend took. */
  private landed: Write | null = null;
  /** The draft the editor has open: the one it loaded, or the one that replaced it. */
  private open: string | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  /**
   * The next write's number. Counted from the time the session began, so a
   * reloaded window never numbers below what the backend holds.
   */
  private nextEdit: number;

  // eslint-disable-next-line no-restricted-properties -- a number that grows across reloads of the window, not the show clock
  constructor(draftApi: DraftApi, retryAfterMs = RETRY_AFTER_MS, firstEdit = Date.now()) {
    this.api = draftApi;
    this.retryAfterMs = retryAfterMs;
    this.nextEdit = firstEdit;
    this.queue = new DraftQueue((write) => this.store(write));
  }

  /** For `useSyncExternalStore`. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getStatus = (): DraftStatus => this.status;

  /**
   * The draft, after every write given before. A change that could not be
   * written yet is the editor's latest, so the draft comes with it (the
   * editor left meanwhile, say).
   */
  async load(): Promise<EditorDraft | null> {
    const draft = await this.peek();
    this.open = draft?.id ?? null;
    return draft;
  }

  /**
   * The draft as `load` gives it, for a reader other than the editor (the
   * Director): what the editor has open stays as it is.
   */
  async peek(): Promise<EditorDraft | null> {
    const draft = await this.queue.run(() => this.api.editorLoad());
    const pending = this.latest;
    if (draft && pending?.draft === draft.id && this.status.notWritten !== null) {
      return { ...draft, quiz: pending.quiz, unsaved: pending.unsaved };
    }
    return draft;
  }

  /**
   * Runs `task` as the one file operation, after every write given before
   * it; gives `BUSY` without running it while another is under way.
   */
  async exclusive<T>(operation: DraftOperation, task: (draftApi: DraftApi) => Promise<T>): Promise<T | typeof BUSY> {
    if (this.status.busy) return BUSY;
    this.update({ busy: operation });
    try {
      return await this.queue.run(() => task(this.api));
    } finally {
      this.update({ busy: null });
    }
  }

  /** Whether an edit given now is kept: not while another draft takes the open one's place. */
  editable(): boolean {
    const busy = this.status.busy;
    return busy !== "new" && busy !== "open" && busy !== "close";
  }

  /**
   * Once an edit given then is kept again (`editable`), the draft the editor
   * has open then: the same one when the file operation was cancelled or
   * failed, another (or none) when it replaced it.
   */
  whenEditable(): Promise<string | null> {
    if (this.editable()) return Promise.resolve(this.open);
    return new Promise((resolve) => {
      const unsubscribe = this.subscribe(() => {
        if (!this.editable()) return;
        unsubscribe();
        resolve(this.open);
      });
    });
  }

  /**
   * The draft `draftId` (or none) took the open one's place: the old one's
   * changes that could not be written are let go, as the quizmaster chose.
   */
  replaced(draftId: string | null): void {
    this.cancelRetry();
    this.latest = null;
    this.open = draftId;
    this.update({ notWritten: null });
  }

  /**
   * Writes `quiz` into the draft `draft` after everything given before;
   * writes still waiting collapse into the latest. `checked` gets what keeps
   * the quiz from being played. A write that fails is tried again until it
   * or a later one works; one for a draft that another has replaced is let
   * go, but not one for the open draft: its change is not in the draft.
   * An unsaved change that waits behind a file operation is told to the
   * backend at once, so closing the app meanwhile asks.
   */
  write(draft: string, quiz: Quiz, unsaved: boolean, checked: (checked: Checked) => void): void {
    this.cancelRetry();
    const write = { draft, quiz, unsaved, edit: this.nextEdit++, checked };
    this.latest = write;
    if (unsaved && this.status.busy !== null) {
      void this.api.editorPending(draft, write.edit).catch(() => undefined);
    }
    this.queue.push(write);
  }

  /**
   * The draft `draft` was saved with `quiz` (inside the save's `exclusive`,
   * so no write has run since), and the save put that quiz in the draft.
   * The latest change is then unsaved exactly when it is another quiz, and
   * that is what the draft gets, whatever `unsaved` it was given with: an
   * Undo while the file was written is back to the quiz saved before, so it
   * was given as saved, and an Undo and Redo back to the quiz being saved
   * was given as unsaved. A change of that quiz not written yet (waiting, or
   * to be tried again) is written as saved, as its old `unsaved` would mark
   * the saved quiz unsaved again; another quiz is written again as unsaved,
   * even one written before, since the save replaced it in the draft.
   */
  saved(draft: string, quiz: Quiz): void {
    const pending = this.latest;
    if (pending?.draft !== draft) return;
    if (pending.quiz !== quiz) this.write(draft, pending.quiz, true, pending.checked);
    else if (pending !== this.landed) this.write(draft, quiz, false, pending.checked);
  }

  private async store(write: Write): Promise<void> {
    try {
      write.checked(await this.api.editorUpdate(write.draft, write.quiz, write.unsaved, write.edit));
      this.landed = write;
      if (write === this.latest) this.update({ notWritten: null });
    } catch (error) {
      // A later write follows anyway, and a replaced draft's quiz is gone.
      if (write !== this.latest || (isRefused(error) && write.draft !== this.open)) return;
      this.update({ notWritten: error });
      this.retry = setTimeout(() => {
        this.retry = null;
        if (this.latest === write) this.queue.push(write);
      }, this.retryAfterMs);
    }
  }

  private cancelRetry() {
    if (this.retry !== null) clearTimeout(this.retry);
    this.retry = null;
  }

  private update(change: Partial<DraftStatus>) {
    const next = { ...this.status, ...change };
    if (next.busy === this.status.busy && next.notWritten === this.status.notWritten) return;
    this.status = next;
    for (const listener of this.listeners) listener();
  }
}
