import { describe, expect, it } from "vitest";
import { nameAfterRename } from "./rename";

describe("nameAfterRename", () => {
  it("shows the old name again when the show refused the rename", () => {
    expect(nameAfterRename({ taken: false }, "Sovy")).toBe("Sovy");
  });

  it("shows the old name when the show took the rename but kept the name", () => {
    expect(nameAfterRename({ taken: true, nameNow: "Sovy" }, "Sovy")).toBe("Sovy");
  });

  it("shows the new name once the show took it", () => {
    expect(nameAfterRename({ taken: true, nameNow: "Výři" }, "Sovy")).toBe("Výři");
  });
});
