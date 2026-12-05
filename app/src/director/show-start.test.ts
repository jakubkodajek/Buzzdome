import { describe, expect, it } from "vitest";
import { translator } from "../i18n";
import type { SessionSummary } from "../types";
import { dayAndTime } from "../format";
import type { ReadLastSession } from "../hooks";
import { positionText, questionWhenRead, resumeInfo, startQuestion, staleFile, staleFor, type DraftState } from "./show-start";

const t = translator("en");
const last: SessionSummary = { meta: { quizTitle: "Pub quiz", sourcePath: null, startedMs: 0, mediaRoot: null, rulesVersion: 1 }, commandCount: 57 };
const edited: DraftState = { title: "Edited", sourcePath: "/quizzes/a.quiz", unsaved: true };
/** The last show as read: `session`, or none to resume. */
const read = (session: SessionSummary | null): ReadLastSession => ({ state: "read", session });
const none = read(null);
const unread: ReadLastSession = { state: "failed", problem: { code: "showNotRead" } };

/** A promise the test settles when it likes. */
function later<T>() {
  let settle!: (value: T) => void;
  const promise = new Promise<T>((resolve) => (settle = resolve));
  return { promise, settle };
}

describe("startQuestion", () => {
  const replaces = t("replaceLastShowConfirm", { title: "Pub quiz" });
  const stale = t("startStaleConfirm", { title: "Edited" });

  it("asks nothing with no show to resume and no newer draft", () => {
    expect(startQuestion(t, none, null, "/quizzes/a.quiz")).toBeNull();
    expect(startQuestion(t, none, { ...edited, unsaved: false }, "/quizzes/a.quiz")).toBeNull();
  });

  it("asks before a new show ends the way back to the last one, whatever it plays, naming the step on its button", () => {
    expect(startQuestion(t, read(last), null)).toEqual({ text: replaces, ok: t("startNewShow"), replaces: true });
    expect(startQuestion(t, read(last), null, "/quizzes/b.quiz")).toEqual({ text: replaces, ok: t("startNewShow"), replaces: true });
  });

  it("asks nothing of a last show that was finished, which a new one loses nothing of", () => {
    expect(startQuestion(t, read({ ...last, finished: "ended" }), null)).toBeNull();
    expect(startQuestion(t, read({ ...last, finished: "playedOut" }), null, "/quizzes/b.quiz")).toBeNull();
    expect(startQuestion(t, read({ ...last, finished: "ended" }), edited, "/quizzes/a.quiz")).toEqual({
      text: t("startStaleConfirm", { title: "Edited" }),
      ok: t("startSavedVersion"),
      replaces: false,
    });
  });

  it("asks before playing the file of a draft with unsaved changes, in the same question as the one about the last show", () => {
    expect(startQuestion(t, none, edited, "/quizzes/a.quiz")).toEqual({ text: stale, ok: t("startSavedVersion"), replaces: false });
    expect(startQuestion(t, read(last), edited, "/quizzes/a.quiz")).toEqual({ text: `${replaces}\n\n${stale}`, ok: t("startNewShow"), replaces: true });
    expect(startQuestion(t, none, edited, "/quizzes/b.quiz")).toBeNull();
    // A show of no quiz file (the demo quiz).
    expect(startQuestion(t, none, edited)).toBeNull();
  });

  it("asks before a new show when the last show could not be read, which then can no longer be resumed", () => {
    const unreadable = t("lastShowUnreadConfirm");
    expect(startQuestion(t, unread, null)).toEqual({ text: unreadable, ok: t("startNewShow"), replaces: true });
    expect(startQuestion(t, unread, null, "/quizzes/b.quiz")).toEqual({ text: unreadable, ok: t("startNewShow"), replaces: true });
    expect(startQuestion(t, unread, edited, "/quizzes/a.quiz")).toEqual({ text: `${unreadable}\n\n${stale}`, ok: t("startNewShow"), replaces: true });
  });
});

describe("questionWhenRead", () => {
  const replaces = t("replaceLastShowConfirm", { title: "Pub quiz" });
  const stale = t("startStaleConfirm", { title: "Edited" });

  /** Whether `promise` settled by now. */
  async function settled(promise: Promise<unknown>) {
    let done = false;
    void promise.then(() => (done = true));
    await new Promise((resolve) => setTimeout(resolve, 0));
    return done;
  }

  it("decides only once the last show was read, which comes in unfinished after the draft", async () => {
    const lastShow = later<ReadLastSession>();
    const draft = later<DraftState | null>();
    const question = questionWhenRead(t, lastShow.promise, draft.promise);
    draft.settle(null);
    expect(await settled(question)).toBe(false);
    lastShow.settle(read(last));
    expect(await question).toEqual({ text: replaces, ok: t("startNewShow"), replaces: true });
  });

  it("decides only once the draft was read, which comes in after the last show", async () => {
    const lastShow = later<ReadLastSession>();
    const draft = later<DraftState | null>();
    const question = questionWhenRead(t, lastShow.promise, draft.promise, "/quizzes/a.quiz");
    lastShow.settle(read(last));
    expect(await settled(question)).toBe(false);
    draft.settle(edited);
    expect(await question).toEqual({ text: `${replaces}\n\n${stale}`, ok: t("startNewShow"), replaces: true });
  });

  it("asks about a recent file's unsaved changes once the draft that holds them is read", async () => {
    const draft = later<DraftState | null>();
    const question = questionWhenRead(t, Promise.resolve(none), draft.promise, "/quizzes/a.quiz");
    expect(await settled(question)).toBe(false);
    draft.settle(edited);
    expect(await question).toEqual({ text: stale, ok: t("startSavedVersion"), replaces: false });
  });

  it("asks nothing once both are read with nothing to lose", async () => {
    expect(await questionWhenRead(t, Promise.resolve(read({ ...last, finished: "ended" })), Promise.resolve(null), "/quizzes/a.quiz")).toBeNull();
  });

  it("asks once the last show could not be read", async () => {
    expect(await questionWhenRead(t, Promise.resolve(unread), Promise.resolve(null))).toEqual({ text: t("lastShowUnreadConfirm"), ok: t("startNewShow"), replaces: true });
  });
});

describe("staleFile", () => {
  it("is a draft with unsaved changes of a quiz file", () => {
    expect(staleFile(edited)).toBe(edited);
    expect(staleFile({ ...edited, unsaved: false })).toBeNull();
    expect(staleFile({ ...edited, sourcePath: null })).toBeNull();
    expect(staleFile(null)).toBeNull();
  });
});

describe("staleFor", () => {
  it("is such a draft only for its own file", () => {
    expect(staleFor(edited, "/quizzes/a.quiz")).toBe(edited);
    expect(staleFor(edited, "/quizzes/b.quiz")).toBeNull();
    expect(staleFor({ ...edited, unsaved: false }, "/quizzes/a.quiz")).toBeNull();
    expect(staleFor(null, "/quizzes/a.quiz")).toBeNull();
  });
});

describe("positionText", () => {
  it("names a question among the questions, another slide among the slides, and the steps around them", () => {
    expect(positionText(t, { at: "question", number: 7, count: 20 })).toBe("question 7 of 20");
    expect(positionText(t, { at: "slide", number: 3, count: 25 })).toBe("slide 3 of 25");
    expect(positionText(t, { at: "beforeSlides" })).toBe(t("positionBeforeSlides"));
    expect(positionText(t, { at: "finalRanking" })).toBe(t("positionFinalRanking"));
    expect(positionText(translator("cs"), { at: "question", number: 7, count: 20 })).toBe("otázka 7/20");
  });
});

describe("resumeInfo", () => {
  const time = dayAndTime(0, "en");

  it("says where the last show stands, when the backend knows", () => {
    expect(resumeInfo(t, "en", { ...last, position: { at: "question", number: 7, count: 20 } })).toBe(`Pub quiz – question 7 of 20, started ${time}`);
    expect(resumeInfo(t, "en", last)).toBe(`Pub quiz – started ${time}`);
  });
});
