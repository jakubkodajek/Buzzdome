import { describe, expect, it } from "vitest";
import { MAX_PLAYER_VOLUME } from "../bindings/Constants";
import { createLevelMemory } from "./sound-levels";

describe("createLevelMemory", () => {
  it("brings a muted channel back at the last level it was heard at", () => {
    const memory = createLevelMemory();
    memory.note("effects", 60);
    memory.note("effects", 35);
    memory.note("effects", 0);
    expect(memory.back("effects")).toBe(35);
  });

  it("brings a channel never heard here back at full", () => {
    expect(createLevelMemory().back("voice")).toBe(MAX_PLAYER_VOLUME);
  });
});
