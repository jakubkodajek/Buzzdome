import { describe, expect, it } from "vitest";
import { draftAfterRename } from "./rename";

describe("draftAfterRename", () => {
  it("shows the show's name once the answer came back, taken or refused", () => {
    expect(draftAfterRename("Výři", "Výři")).toBeNull();
  });

  it("keeps what the quizmaster typed again while the answer was on its way", () => {
    expect(draftAfterRename("Výři a sovy", "Výři")).toBe("Výři a sovy");
  });

  it("keeps nothing typed as nothing", () => {
    expect(draftAfterRename(null, "Výři")).toBeNull();
  });
});
