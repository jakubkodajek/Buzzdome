import { describe, expect, it } from "vitest";
import { DEFAULT_WELCOME } from "../bindings/Constants";
import { translator } from "../i18n";
import type { Welcome } from "../types";
import { fixedItemStatus, registrationPages, welcomePages } from "./fixed-items";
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
