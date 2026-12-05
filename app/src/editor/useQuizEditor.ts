import { useCallback, useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { api } from "../api";
import { useApp, useReport } from "../app-context";
import { useLatest, useRecentFiles } from "../hooks";
import { mediaPicker, type MediaKind } from "../media";
import { quizName, quizPicker } from "../quiz";
import type { EditorDraft, Quiz, SheetExport, SheetImport } from "../types";
import { BUSY, DraftSession, heldIn, type DraftApi, type DraftHeld, type DraftOperation, type DraftStatus } from "./draft-session";
import { createStore, useStore, type Store } from "../store";
import { editorReducer, isUnsaved, LOADING, type EditorState, type OpenQuiz } from "./editor-state";
import type { Edit } from "./history";
import { listSeparator } from "./sheet";
import { confirmAction, confirmChanged, confirmSave } from "../confirm";
import { fileName } from "../format";
import { saveDraft } from "./save-draft";

// One draft for the whole app, so one session, outliving the editor screen:
// whatever it wrote is on disk before the screen opens again and loads it.
const drafts = new DraftSession(api);

/**
 * The editor's draft for a reader outside it (the Director), after every
 * change the editor gave before; what the editor has open stays as it is.
 */
export function loadDraftAfterWrites(): Promise<EditorDraft | null> {
  return drafts.peek();
}

/** The draft whose quiz file changed on disk the quizmaster was told of, so the editor opening again does not tell it again. */
let toldChanged: string | null = null;

/** The open quiz with its undo as the screen last had it, to go on from when it opens again (after a test run, say). */
const lastOpen = createStore<OpenQuiz | null>(null);

export interface QuizEditor {
  state: EditorState;
  /** The file operation under way, and why the latest change is not in the draft, if it is not. */
  status: DraftStatus;
  /**
   * Changes the quiz; `merge` joins quick changes of one field into one undo
   * step. Whether the edit was taken: not while another draft is taking the
   * open one's place (File › New, Open or Close runs), nor once the editor
   * is gone (the quizmaster left Studio), as nothing would land then.
   */
  edit: (edit: Edit, merge?: string) => boolean;
  /** Once edits are taken again, the id of the draft open then (null for none, also once the editor is gone); at once when they are now. */
  whenEditable: () => Promise<string | null>;
  undo: () => void;
  redo: () => void;
  // File operations resolve to whether they happened (not cancelled, not
  // failed, not refused while another one was under way).
  /** Starts a new quiz called `title` (the untitled name when empty). */
  newQuiz: (title: string) => Promise<boolean>;
  /**
   * Opens `recent`, a file in `recentFiles`, or a file the user picks.
   * Resolves to the draft opened (a file from an older version may break
   * newer rules, or have what this version leaves out), or false when
   * nothing was opened.
   */
  openQuiz: (recent?: string) => Promise<EditorDraft | false>;
  /**
   * Quiz files opened, saved or played lately, newest first; not the one
   * open, which opening again would reload and so lose its undo.
   */
  recentFiles: string[];
  /** Takes a file off `recentFiles`; the file itself stays where it is. */
  forgetRecentFile: (path: string) => void;
  save: () => Promise<boolean>;
  saveAs: () => Promise<boolean>;
  closeQuiz: () => Promise<boolean>;
  /** Loads the draft again, after it could not be read. */
  reload: () => void;
  /** Throws away a draft that cannot be read, once the quizmaster confirms it. */
  discardUnreadable: () => Promise<boolean>;
  /** Asks for a media file and copies it into the quiz; its reference, or null if none was picked. */
  pickMedia: (kinds: MediaKind[]) => Promise<string | null>;
  /** Plays the quiz as a show (see `onTestRun`), from its start or from slide `from`. */
  testRun: (from?: number) => Promise<boolean>;
  /** Asks for a spreadsheet and reads its slides, copying their media into the quiz, for the editor to insert. */
  importSheet: () => Promise<SheetImport | false>;
  /** Asks where to and writes `quiz` as a CSV file named after `name`, with its media next to it. */
  exportSheet: (quiz: Quiz, name: string) => Promise<SheetExport | false>;
}

/**
 * The quiz editor: the open quiz with undo, kept in the backend's draft
 * after every change, and the file operations. `onTestRun` is called once
 * a test show has started.
 */
export function useQuizEditor(onTestRun: () => void): QuizEditor {
  const { t, lang, caution } = useApp();
  const [state, dispatch] = useReducer(editorReducer, LOADING);
  const status = useSyncExternalStore(drafts.subscribe, drafts.getStatus);
  const report = useLatest(useReport());
  // Kept by the backend, which opens only a recent file in its list.
  const { files: recentFiles, reload: readRecentFiles, forget: forgetRecentFile } = useRecentFiles();
  // The quiz the backend has; nothing is written back that came from it.
  const written = useRef<Quiz | null>(null);
  const [loads, setLoads] = useState(0);
  // A restored draft whose quiz file another program changed since: Save will ask, so say so once now.
  const tellChanged = useLatest((draft: EditorDraft | null) => {
    if (!draft?.sourceChanged || !draft.sourcePath || toldChanged === draft.id) return;
    toldChanged = draft.id;
    caution(t("sourceChangedNotice", { name: fileName(draft.sourcePath) }));
  });

  useEffect(() => {
    let alive = true;
    drafts.load().then(
      (draft) => {
        if (!alive) return;
        written.current = draft?.quiz ?? null;
        dispatch({ type: "loaded", draft, kept: lastOpen.get() });
        tellChanged.current(draft);
      },
      // Not "no draft": the quizmaster chooses what becomes of it.
      (error: unknown) => {
        if (alive) dispatch({ type: "unreadable", error });
      },
    );
    return () => {
      alive = false;
    };
  }, [loads, tellChanged]);

  // Whether the editor is still on screen: an answer that comes once the quizmaster left Studio (the AI assistant's, say) changes nothing.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const open = state.status === "open" ? state : null;
  useEffect(() => {
    if (state.status !== "loading") lastOpen.set(state.status === "open" ? state : null);
  }, [state]);
  const draftId = open?.draftId ?? null;
  const present = open?.history.present ?? null;
  const unsaved = open !== null && isUnsaved(open);
  useEffect(() => {
    if (!draftId || !present || present === written.current) return;
    written.current = present;
    drafts.write(draftId, present, unsaved, (checked) => dispatch({ type: "checked", quiz: present, ...checked }));
  }, [draftId, present, unsaved]);

  /**
   * Runs a file operation as the only one; a failure is shown, not
   * thrown, and gives false, as does one refused while another runs: the
   * quizmaster is told why nothing happened.
   */
  const attempt = <T>(operation: DraftOperation, task: (draftApi: DraftApi) => Promise<T | false>): Promise<T | false> =>
    drafts.exclusive(operation, task).then(
      (result) => {
        if (result !== BUSY) return result;
        caution(t("editorBusy"));
        return false as const;
      },
      (error: unknown) => {
        report.current(error);
        return false as const;
      },
    );

  /** Puts `draft` (or none) in place of the open one. */
  const load = (draft: EditorDraft | null) => {
    drafts.replaced(draft?.id ?? null);
    written.current = draft?.quiz ?? null;
    dispatch({ type: "loaded", draft });
  };

  /**
   * Saves over the quiz file the draft came from, unless `saveAs`, else where the quizmaster picks; whether it was saved.
   * Asks first when that file changed on disk since it was opened (`saveDraft`).
   */
  const saveWith = async (draftApi: DraftApi, saveAs: boolean) => {
    if (!open) return false;
    const quiz = open.history.present;
    // Typing on while the file is written starts a step of its own, so one step is the quiz as saved.
    dispatch({ type: "closeStep" });
    const picker = quizPicker(t, quizName(t, quiz));
    const saved = await saveDraft({ editorSave: draftApi.editorSave, confirmChanged: (name) => confirmChanged(t, name) }, open.draftId, quiz, saveAs, picker);
    if (saved === null) return false;
    drafts.saved(open.draftId, quiz);
    dispatch({ type: "saved", quiz, ...saved });
    readRecentFiles();
    return true;
  };
  const save = (saveAs: boolean) => attempt("save", (draftApi) => saveWith(draftApi, saveAs));

  /** Whether the open quiz may make way for another: asks to save unsaved changes first, and goes on once they are saved or let go. */
  const mayLeave = async (draftApi: DraftApi) => {
    if (!open || !unsaved) return true;
    const choice = await confirmSave(t, t("unsavedAsk", { title: quizName(t, open.history.present) }));
    return choice === "discard" || (choice === "save" && (await saveWith(draftApi, false)));
  };

  /** Discards the draft, also one that cannot be read, once `confirmed`. */
  const discard = (confirmed: (draftApi: DraftApi) => Promise<boolean>) =>
    attempt("close", async (draftApi) => {
      if (!(await confirmed(draftApi))) return false;
      await draftApi.editorClose();
      load(null);
      return true;
    });

  // Edits given while another draft takes the open one's place would be lost with it, as would those given once the editor is gone.
  const editable = () => mounted.current && drafts.editable();

  return {
    state,
    status,
    edit: (edit, merge) => {
      if (!editable()) return false;
      // eslint-disable-next-line no-restricted-properties -- when the author typed, to merge quick edits into one undo step
      dispatch({ type: "edit", edit, merge, at: Date.now() });
      return true;
    },
    whenEditable: async () => {
      const draft = await drafts.whenEditable();
      return mounted.current ? draft : null;
    },
    undo: () => {
      if (editable()) dispatch({ type: "undo" });
    },
    redo: () => {
      if (editable()) dispatch({ type: "redo" });
    },
    newQuiz: (title) =>
      attempt("new", async (draftApi) => {
        if (!(await mayLeave(draftApi))) return false;
        load(await draftApi.editorNew(quizName(t, { title })));
        return true;
      }),
    openQuiz: (recent) =>
      attempt("open", async (draftApi) => {
        if (!(await mayLeave(draftApi))) return false;
        // The list changes when a file opens, and when a recent one is gone.
        const draft = await draftApi.editorOpen(recent ?? null, quizPicker(t)).finally(readRecentFiles);
        if (!draft) return false;
        load(draft);
        return draft;
      }),
    recentFiles: recentFiles.filter((path) => path !== open?.sourcePath),
    forgetRecentFile: (path) => void forgetRecentFile(path).catch(report.current),
    save: () => save(false),
    saveAs: () => save(true),
    closeQuiz: () => discard(mayLeave),
    reload: () => {
      dispatch({ type: "loading" });
      setLoads((n) => n + 1);
    },
    discardUnreadable: () => discard(() => confirmAction(t, t("discardUnreadableDraft"), t("discardDraft"))),
    pickMedia: async (kinds) => {
      const picked = await attempt("media", async (draftApi) => {
        if (!open) return false;
        return (await draftApi.editorAddMedia(open.draftId, kinds, mediaPicker(t, kinds))) ?? false;
      });
      return picked === false ? null : picked;
    },
    importSheet: () =>
      attempt("import", async (draftApi) => {
        if (!open) return false;
        return (await draftApi.editorImportSheet(open.draftId, { filter: t("sheetFiles") })) ?? false;
      }),
    exportSheet: (quiz, name) =>
      attempt("export", async (draftApi) => {
        if (!open) return false;
        const picker = { filter: t("csvFile"), fileName: name };
        return (await draftApi.editorExportSheet(open.draftId, quiz, listSeparator(lang), lang, picker)) ?? false;
      }),
    testRun: (from) =>
      attempt("testRun", async (draftApi) => {
        if (!open) return false;
        await draftApi.editorTestRun(open.draftId, open.history.present, from ?? null);
        // The show runs now: the Director shows it.
        onTestRun();
        return true;
      }),
  };
}

/** A store for `useDraftState`, made once outside the screen so its value outlives it. */
export function draftStore<T>(): Store<DraftHeld<T>> {
  return createStore<DraftHeld<T>>({ draftId: null, value: null });
}

/**
 * State that belongs to the open draft, such as a clipboard, kept in
 * `store` while the screen is not shown: once another draft is open it
 * reads as null, so nothing of one quiz (the name of one of its media
 * files) lands in another.
 */
export function useDraftState<T>(store: Store<DraftHeld<T>>, draftId: string | null): [T | null, (value: T | null) => void] {
  const held = useStore(store);
  const set = useCallback((value: T | null) => store.set({ draftId, value }), [store, draftId]);
  return [heldIn(held, draftId), set];
}

/** The id of the draft open in `editor`, if one is. */
export function openDraftId(editor: QuizEditor): string | null {
  return editor.state.status === "open" ? editor.state.draftId : null;
}
