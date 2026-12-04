import { describe, expect, it } from "vitest";
import { DEFAULT_WELCOME } from "../bindings/Constants";
import { translator } from "../i18n";
import type { Quiz, ValidationError, Welcome } from "../types";
import { newSlide } from "./slides";
import { fixedItemStatus, fixedItemView, registrationHeader, registrationPages, welcomeHeader, welcomePages, welcomeProblemLevel } from "./fixed-items";
import type { PropertyRow } from "./property-rows";

const t = translator("en");

/** The welcome screen's rows by id, with what each change asked for. */
function rows(welcome: Welcome) {
  const changes: Partial<Welcome>[] = [];
  const pages = welcomePages(t, { welcome, quizTitle: "Quiz", change: (change) => changes.push(change), pickMedia: async () => null });
  const byId = new Map<string, PropertyRow>(pages.flatMap((p) => p.sections.flatMap((s) => s.rows)).map((row) => [row.id, row]));
  return { byId, changes };
}

describe("the fixed items of the slide list", () => {
  it("edit every field of the welcome screen, on one page", () => {
    const { byId } = rows(DEFAULT_WELCOME);
    expect([...byId.keys()]).toEqual(["welcome.on", "welcome.heading", "welcome.footer", "welcome.logo", "welcome.intro", "welcome.introSound"]);
  });

  it("switch the welcome screen on and set its files through the rows' values", () => {
    const { byId, changes } = rows(DEFAULT_WELCOME);
    const on = byId.get("welcome.on")?.value;
    if (on?.kind === "flag") on.set(true);
    const intro = byId.get("welcome.intro")?.value;
    expect(intro?.kind === "media" && intro.accepts("media/loop.mp4")).toBe(true);
    expect(intro?.kind === "media" && intro.accepts("media/song.mp3")).toBe(false);
    if (intro?.kind === "media") intro.set("media/loop.mp4");
    expect(changes).toEqual([{ on: true }, { intro: "media/loop.mp4" }]);
  });

  it("offer the video's sound only once the intro is a video", () => {
    const sound = (welcome: Welcome) => (rows(welcome).byId.get("welcome.introSound")?.control as { props: { disabled?: boolean } }).props.disabled;
    expect(sound({ ...DEFAULT_WELCOME, intro: "media/hall.jpg" })).toBe(true);
    expect(sound({ ...DEFAULT_WELCOME, intro: "media/loop.webm" })).toBe(false);
  });

  it("tell what the registration is, with nothing to set, and say which item is shown", () => {
    const [page] = registrationPages(t);
    expect(page.sections.flatMap((s) => s.rows).every((row) => row.value === undefined)).toBe(true);
    expect(fixedItemStatus(t, "registration", DEFAULT_WELCOME)).toBe(t("lobby"));
    expect(fixedItemStatus(t, "welcome", DEFAULT_WELCOME)).toBe(`${t("welcomeScreen")} · ${t("welcomeOff")}`);
    expect(fixedItemStatus(t, "welcome", { ...DEFAULT_WELCOME, on: true })).toBe(t("welcomeScreen"));
  });
});

describe("the fixed items' panel headers", () => {
  it("say when the projector shows the registration, as the show opens on the welcome screen or not", () => {
    const after = registrationHeader(t, { ...DEFAULT_WELCOME, on: true });
    const first = registrationHeader(t, { ...DEFAULT_WELCOME, on: false });
    expect(after.subtitle).toBe(t("registrationItemHint"));
    expect(first.subtitle).toBe(t("registrationItemHintFirst"));
    expect(first.subtitle).not.toBe(after.subtitle);
  });

  it("let their sentence wrap, as a slide's header does not", () => {
    expect(registrationHeader(t, DEFAULT_WELCOME).wraps).toBe(true);
    expect(welcomeHeader(t, DEFAULT_WELCOME).wraps).toBe(true);
  });
});

describe("the welcome item's badge", () => {
  const welcomeLogo: ValidationError = { slideId: null, welcome: true, problem: { code: "welcomeMedia", place: "logo", file: "media/logo.mp4", issue: { type: "wrongType", expected: ["image"] } } };
  const onSlide: ValidationError = { slideId: "s1", welcome: false, problem: { code: "questionTextEmpty" } };
  const ofQuiz: ValidationError = { slideId: null, welcome: false, problem: { code: "noSlides" } };
  it("goes by what the core says is on the welcome screen", () => {
    expect(welcomeProblemLevel([welcomeLogo], [])).toBe("problem");
    expect(welcomeProblemLevel([ofQuiz], [{ ...welcomeLogo }])).toBe("warning");
    expect(welcomeProblemLevel([welcomeLogo], [welcomeLogo])).toBe("problem");
    expect(welcomeProblemLevel([onSlide, ofQuiz], [onSlide])).toBeNull();
  });
});

describe("what a fixed item draws", () => {
  const welcome: Welcome = { ...DEFAULT_WELCOME, on: true, heading: "Pub quiz", footer: "Good luck" };
  const quiz: Quiz = { schemaVersion: 4, title: "Quiz night", theme: null, slides: [newSlide("question", "q"), newSlide("final", "f")], welcome };

  it("is the welcome screen with the quiz's texts, or the registration, before any slide", () => {
    const shown = fixedItemView("welcome", quiz);
    expect(shown.phase.phase).toBe("welcome");
    expect(shown.welcome).toEqual(welcome);
    expect(shown.quizTitle).toBe("Quiz night");
    expect(shown.slide).toBeNull();
    const registration = fixedItemView("registration", quiz);
    expect(registration.phase.phase).toBe("lobby");
    expect(registration.slideCount).toBe(2);
  });
});
