import { describe, expect, it } from "vitest";
import type { Pronunciation } from "../types";
import { occurrences, pronounce } from "./pronunciation";

const entry = (word: string, sayAs: string): Pronunciation => ({ word, sayAs });

describe("pronounce", () => {
  const dictionary = [entry("Connery", "Koneri"), entry("Sean Connery", "Šón Koneri"), entry("Dvořák", "Dvoržák")];

  it("says a word of the list as written for it, whatever its case", () => {
    expect(pronounce("Kdo hrál s Connerym? Connery!", dictionary)).toBe("Kdo hrál s Connerym? Koneri!");
    expect(pronounce("CONNERY a connery", dictionary)).toBe("Koneri a Koneri");
  });

  it("finds only a whole word, not one inside another", () => {
    expect(pronounce("Conneryho film", dictionary)).toBe("Conneryho film");
    expect(pronounce("XConnery 2Connery Connery2", dictionary)).toBe("XConnery 2Connery Connery2");
    expect(pronounce("(Connery), „Connery“ a Connery.", dictionary)).toBe("(Koneri), „Koneri“ a Koneri.");
  });

  it("tells accents apart but not the case of an accented letter", () => {
    expect(pronounce("Dvorak a DVOŘÁK", dictionary)).toBe("Dvorak a Dvoržák");
    // A word composed differently (e + combining caron) is the same word.
    expect(pronounce("Dvořák", dictionary)).toBe("Dvoržák");
  });

  it("finds the longest entry first and replaces each place once", () => {
    expect(pronounce("Sean Connery, tedy Connery", dictionary)).toBe("Šón Koneri, tedy Koneri");
    expect(pronounce("Sean   Connery", dictionary)).toBe("Šón Koneri");
    // What an entry says is not looked up again.
    expect(pronounce("Bond", [entry("Bond", "Bond James"), entry("James", "Džejms")])).toBe("Bond James");
  });

  it("finds a phrase with signs in it as written", () => {
    expect(pronounce("Jazyk C++ a C#", [entry("C++", "cé plus plus"), entry("C#", "sí šárp")])).toBe("Jazyk cé plus plus a sí šárp");
  });

  it("changes nothing with an empty list or entries that say nothing yet", () => {
    expect(pronounce("Connery", [])).toBe("Connery");
    expect(pronounce("Connery", [entry("Connery", "  "), entry(" ", "nic")])).toBe("Connery");
    expect(pronounce("", dictionary)).toBe("");
  });

  it("takes the first of two entries for one word", () => {
    expect(pronounce("Goethe", [entry("Goethe", "Gété"), entry("goethe", "Góte")])).toBe("Gété");
  });
});

describe("occurrences", () => {
  it("counts each entry where pronounce finds it, the longest at a place", () => {
    const dictionary = [entry("Connery", "Koneri"), entry("Sean Connery", ""), entry("Conery", "Koneri")];
    expect(occurrences(["Sean Connery hrál Bonda.", "Connery, connery", "Conneryho"], dictionary)).toEqual([2, 1, 0]);
    expect(occurrences(["Connery"], [])).toEqual([]);
    expect(occurrences(["Connery"], [entry("", "Koneri")])).toEqual([0]);
  });
});
