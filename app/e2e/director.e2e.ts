// Every Director tab in the real app, before a show and during one: each
// button clicked once (nothing may break), then the controls that change a
// show checked for what they do.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { StringKey } from "../src/i18n";
import { translator } from "../src/i18n";
import type { GameView, ShowResults, SoundChannel, SoundLevels } from "../src/types";
import { App, t, waitFor } from "./harness";

let app: App;

beforeAll(async () => {
  app = await App.launch();
});

afterAll(async () => {
  await app?.quit();
  app?.forget();
});

// The Lights tab has its own crawl (lights.e2e.ts): with a button or more for
// each of its looks, a crawl of it takes long enough to need a test of its own.
const TABS: StringKey[] = ["tabQuestions", "tabTeams", "tabResponses", "tabResults", "tabBuzzers", "tabMedia", "tabReceiver", "tabSettings"];

/**
 * Buttons the crawl leaves alone: they open the system's file picker, which
 * the file tests drive, or its print dialog, leave the Director (the editor
 * has its own tests), end the show or the app, or start one. Going to the
 * final, starting over and resetting the scores have their own tests: in a
 * crawl they would skip the questions the command panel test plays, or
 * clear what the results test reads, whenever they happen to be enabled.
 * Downloading the voices fetches and unpacks a model of over 100 MB, and no
 * show starts while it unpacks (`VoiceInstalling`), so the tests after the
 * crawl could not start theirs; the editor's tests read with no model.
 */
const NOT_CLICKED: (StringKey | { text: string })[] = [
  "openQuiz",
  "importTeams",
  "exportLog",
  "resultsExport",
  "resultsPrint",
  "mediaAddHint",
  "quizEditor",
  "backToEditor",
  "endShow",
  "closeAppKeepShow",
  "demoQuiz",
  "resume",
  "goToFinal",
  "startOver",
  "resetScores",
  "voicesDownload",
];

const player = (view: GameView, buzzer: number) => {
  const found = view.players.find((p) => p.buzzer === buzzer);
  if (!found) throw new Error(`no buzzer ${buzzer}`);
  return found;
};

/** Chooses `value` in the Settings tab's list that offers all of `values`. */
async function chooseSetting(value: string, ...values: string[]): Promise<void> {
  for (const element of await app.page.findAll(".tab-body select")) {
    const options = await app.page.execute<string[]>("return [...arguments[0].options].map((o) => o.value);", [element]);
    if (values.every((v) => options.includes(v))) {
      await app.page.execute("const s = arguments[0]; s.value = arguments[1]; s.dispatchEvent(new Event('change', { bubbles: true })); return true;", [element, value]);
      return;
    }
  }
  throw new Error(`no list of ${values.join(", ")}`);
}

describe("the Director", () => {
  test("every tab and button works before a show", async () => {
    for (const tab of TABS) {
      await app.tab(tab);
      await app.clickEverything(".tab-body", NOT_CLICKED);
    }
    await app.assertHealthy();
    expect(await app.view()).toBeNull();
  });

  test("the check before the show: what is not ready, a fix for each, then hidden", async () => {
    // The crawl before may leave the projector open: its click on "Close
    // projector" can come within the projector switch's guard of the open
    // and is then dropped, as a double click is.
    if (await app.invoke<boolean>("host_window_open")) await app.invoke("close_host_window");
    await waitFor("the projector closed", async () => !(await app.invoke<boolean>("host_window_open")));
    await app.press("demoQuiz");
    await app.waitView("the lobby", (v) => v.phase.phase === "lobby");
    await app.seeText(t("launchCheck"));
    // The receiver, the buzzers, the projector, the sound, reading aloud and the disk, whose free space the system tells.
    expect(await app.count(".launch-item")).toBe(6);
    // Reading aloud is switched for this show from the check, as the quiz does not read.
    await app.seeText(t("launchVoiceOff"));
    await app.press("launchReadAloudOn");
    await app.waitView("reading switched on", (v) => v.readAloud === "questionAndAnswers");
    await app.press("launchReadAloudOff");
    await app.waitView("reading switched off", (v) => v.readAloud === "off");
    await app.seeText(t("launchNoBuzzers"));
    await app.tab("tabBuzzers");
    await app.page.click(await app.$(".buzzer-grid .buzzer:nth-child(1) .key-big"));
    await app.seeText(t("launchBuzzersRegistered", { players: 1 }));
    await app.seeText(t("launchProjectorClosed"));
    // The check's own fix, not the command panel's button of the same name.
    const [openFix] = await app.page.findAllXPath(`//section[contains(@class, "launch-check")]//button[normalize-space(.) = "${t("openProjectorWindow")}"]`);
    await app.page.click(openFix);
    await waitFor("the projector open", async () => !(await app.bodyText()).includes(t("launchProjectorClosed")));
    await app.press("launchPlaySound");
    await app.press("launchSoundHeardButton");
    await app.seeText(t("launchSoundHeard"));
    await app.assertHealthy();
    await app.press("launchHide");
    await waitFor("the check hidden", async () => (await app.count(".launch-check")) === 0);
  });

  test("every tab and button works during a show", async () => {
    // The show the check before it started, still in the lobby.
    await app.tab("tabBuzzers");
    for (const buzzer of [1, 2, 3]) await app.page.click(await app.$(`.buzzer-grid .buzzer:nth-child(${buzzer}) .key-big`));
    for (const tab of TABS) {
      await app.tab(tab);
      await app.clickEverything(".tab-body", NOT_CLICKED);
    }
    await app.assertHealthy();
    expect(await app.view()).not.toBeNull();
  });

  test("the sound controls switch what the show reads, and mute each level and bring it back", async () => {
    const before = (await app.view())!;
    const readSwitch = async (n: number) => app.page.click(await app.$(`.sound-controls .command-row button:nth-child(${n})`));
    // The demo quiz reads nothing: a tap reads the questions with their answers, the next one nothing.
    expect(before.readAloud).toBe("off");
    await readSwitch(1);
    await app.waitView("questions read with their answers", (v) => v.readAloud === "questionAndAnswers");
    await readSwitch(2);
    await app.waitView("the right answer read", (v) => v.readCorrectAnswer !== before.readCorrectAnswer);
    await readSwitch(3);
    await app.waitView("info slides read", (v) => v.readInfoSlides !== before.readInfoSlides);
    // The level sliders show, folded first on a short window, and fold away again at the end.
    const fold = async () => app.page.click(await app.$(".sound-controls .command-row button:nth-child(4)"));
    const folded = (await app.count(".sound-level")) === 0;
    if (folded) await fold();
    await waitFor("the level sliders", async () => (await app.count(".sound-level")) === 3);
    const levels = () => app.invoke<SoundLevels>("sound_levels");
    const was = await levels();
    const channels: SoundChannel[] = ["voice", "effects", "music"];
    for (const [i, channel] of channels.entries()) {
      // The level's name: a tap mutes it, a second brings back the level it had.
      const name = async () => app.$(`.sound-controls > .sound-level:nth-child(${i + 2}) .sound-level-name`);
      await app.page.click(await name());
      await waitFor(`${channel} muted`, async () => (await levels())[channel] === 0);
      await app.page.click(await name());
      await waitFor(`${channel} back`, async () => (await levels())[channel] === was[channel]);
    }
    // The switches flipped back, so the show reads as it did; each was last flipped seconds ago, past its guard.
    for (const n of [1, 2, 3]) await readSwitch(n);
    if (folded) await fold();
    await app.waitView("reading as before", (v) => v.readAloud === before.readAloud && v.readCorrectAnswer === before.readCorrectAnswer && v.readInfoSlides === before.readInfoSlides);
    await app.assertHealthy();
  });

  test("the command panel's buttons all work, step after step, to the end of the show", async () => {
    // Whatever the step offers, clicked as it comes: a show played with the panel alone.
    // Its list, that is: the sound controls at its foot act the same at every step (tested above).
    await app.answerQuestions(true);
    for (let round = 0; round < 80; round++) {
      const view = (await app.view())!;
      if (!view.controls.next && !view.controls.judge) break;
      await app.clickEverything(".command-list", [...NOT_CLICKED, "restartQuestion", "previousSlide", "openProjectorWindow", "closeProjectorWindow"]);
      if (view.controls.judge) await app.step("right");
      else await app.step("next");
      await app.waitView("the next step", (v) => v.slideIndex !== view.slideIndex || JSON.stringify(v.phase) !== JSON.stringify(view.phase));
    }
    const end = (await app.view())!;
    expect(end.controls.next).toBe(false);
    await app.assertHealthy();
  });

  test("Results: the ranking and every question the show asked", async () => {
    const results = (await app.invoke<ShowResults | null>("show_results"))!;
    const buzzers = (await app.view())!.players.map((p) => p.buzzer);
    expect(results.players.map((p) => p.buzzer).sort((a, b) => a - b)).toEqual([...buzzers].sort((a, b) => a - b));
    expect(results.questions.length).toBeGreaterThan(0);
    // What the questions gave and the points added by hand make the score.
    for (const p of results.players) expect(p.rounds.reduce((sum, points) => sum + points, p.adjusted)).toBe(p.score);
    await app.tab("tabResults");
    // The tab draws the results a moment after it opens.
    const rows = async () => [await app.count(".results-body > .grid tbody tr"), await app.count(".results-question")];
    await waitFor("the results drawn", async () => (await rows()).join() === [results.players.length, results.questions.length].join()).catch(async (error) => {
      throw new Error(`${error}: the tab shows ${(await rows()).join(" players, ")} questions`);
    });
    await app.assertHealthy();
  });

  // The system's file picker is driven through the X server (`App.pickFile`).
  test.skipIf(process.platform !== "linux")("Results: exported to a CSV file through the system's picker", async () => {
    const results = (await app.invoke<ShowResults | null>("show_results"))!;
    const file = join(app.data, "results.csv");
    await app.tab("tabResults");
    await app.press("resultsExport");
    await app.pickFile(file);
    await waitFor("the results file", async () => existsSync(file));
    const rows = readFileSync(file, "utf8").split("\r\n").filter(Boolean);
    // Czech: cells split at semicolons, as Excel set for Czech reads them.
    expect(rows[0]).toMatch(new RegExp(`^\uFEFF${t("colPlace")};${t("colBuzzer")};${t("name")};`));
    expect(rows).toHaveLength(results.players.length + 1);
    await app.seeText(t("resultsSaved"));
    await app.assertHealthy();
  });

  test("Teams: scores, disabling and names change the show", async () => {
    await app.tab("tabTeams");
    const row = (buzzer: number) => app.$(`.teams-tab tbody tr:nth-child(${buzzer}) td:nth-child(3)`);
    const before = (await app.view())!;
    await app.page.click(await row(1));
    await app.press({ text: "+10" });
    await app.waitView("10 more", (v) => player(v, 1).score === player(before, 1).score + 10);
    await app.press({ text: "-1" });
    await app.waitView("1 less", (v) => player(v, 1).score === player(before, 1).score + 9);
    await app.press("disable");
    await app.waitView("disabled", (v) => !player(v, 1).enabled);
    await app.press("enable");
    await app.waitView("enabled", (v) => player(v, 1).enabled);
    // A name typed into the table, with Czech letters.
    const name = await app.$(".teams-tab tbody tr:nth-child(2) .cell-input");
    await app.page.clear(name);
    await app.page.type(name, "Žluťoučký kůň");
    await app.waitView("the name", (v) => player(v, 2).name === "Žluťoučký kůň");
    // A new buzzer by number.
    const number = await app.$(".teams-tab input.add-buzzer");
    await app.page.type(number, "42");
    await app.press("addPlayer");
    await app.waitView("buzzer 42", (v) => v.players.some((p) => p.buzzer === 42));
    // Every score and time back to zero, once asked; the show stays where it is.
    const slide = (await app.view())!.slideIndex;
    await app.press("resetScores");
    expect(await app.asked()).toContain(t("resetScoresConfirm"));
    await app.waitView("scores reset", (v) => v.slideIndex === slide && v.players.every((p) => p.score === 0 && p.totalAnswerMs === 0));
    await app.assertHealthy();
  });

  test("Questions: jumping to a slide, to the final and back to registration", async () => {
    await app.tab("tabQuestions");
    await app.clickInView(".slide-grid tbody tr:nth-child(3) td:nth-child(1)");
    await app.step("goToSelected");
    await app.waitView("slide 3", (v) => v.slideIndex === 2);
    await app.answerQuestions(true);
    // A jump is a step too: the step guard drops one that follows another too fast.
    await app.step("goToFinal");
    expect(await app.asked()).toContain(t("goToFinalConfirm"));
    await app.waitView("the final", (v) => v.phase.phase === "final");
    // Starting over keeps the players and goes back to registration.
    const players = (await app.view())!.players.map((p) => p.buzzer);
    await app.step("startOver");
    expect(await app.asked()).toContain(t("startOverConfirm"));
    const same = (v: GameView) => v.players.map((p) => p.buzzer).join() === players.join();
    await app.waitView("registration again", (v) => v.phase.phase === "lobby" && same(v) && v.players.every((p) => p.score === 0));
  });

  test("Settings: the language switches the whole Director and back", async () => {
    await app.tab("tabSettings");
    const choose = (lang: string) => chooseSetting(lang, "cs", "en");
    await choose("en");
    try {
      const en = translator("en");
      // A legend of the Settings page: the setup tabs hide their names in a narrow window (the Windows runner's).
      await app.seeText(en("language"));
      await waitFor("English buttons", () => app.hasButton("next").then((czech) => !czech || t("next") === en("next")));
      await app.assertHealthy();
    } finally {
      // Back in Czech even when a check failed, so the tests after it find their texts.
      await choose("cs");
    }
    await app.seeText(t("language"));
  });

  test("Settings: the dark look darkens the Director and back", async () => {
    await app.tab("tabSettings");
    const choose = (look: string) => chooseSetting(look, "light", "dark", "system");
    const dark = () => app.count(".director.dark");
    expect(await dark()).toBe(0);
    await choose("dark");
    await waitFor("the dark look", async () => (await dark()) === 1);
    await app.assertHealthy();
    await choose("light");
    await waitFor("the light look", async () => (await dark()) === 0);
  });

  test("nothing failed in either window", async () => {
    await app.assertHealthy();
  });
});
