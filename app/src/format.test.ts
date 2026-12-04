import { describe, expect, it } from "vitest";
import { calendarDay, charCount, firstChars, dayAndTime, decibels, diskSize, fileName, minutesAndSeconds, parseTrackTime, scoreDigits, seconds, signed, timeOfDay, trackTime } from "./format";

describe("format", () => {
  it("writes a day as each language does", () => {
    const day = Date.UTC(2026, 9, 26, 12);
    expect(calendarDay(day, "cs")).toBe("26. 10. 2026");
    expect(calendarDay(day, "en")).toBe("26/10/2026");
  });

  it("writes a time of day in either language to the second, on a 24-hour clock", () => {
    const morning = new Date(2026, 9, 26, 9, 7, 5).getTime();
    const evening = new Date(2026, 9, 26, 21, 47, 50).getTime();
    expect([timeOfDay(morning, "cs"), timeOfDay(evening, "cs")]).toEqual(["09:07:05", "21:47:50"]);
    expect([timeOfDay(morning, "en"), timeOfDay(evening, "en")]).toEqual(["09:07:05", "21:47:50"]);
  });

  it("writes a moment to the minute as each language does", () => {
    const moment = Date.UTC(2026, 10, 7, 18, 42);
    expect(dayAndTime(moment, "cs", "Europe/Prague")).toBe("7. 11. 2026 19:42");
    expect(dayAndTime(moment, "en", "Europe/Prague")).toBe("07/11/2026, 19:42");
  });

  it("writes scores", () => {
    expect([signed(10), signed(0), signed(-5)]).toEqual(["+10", "0", "-5"]);
    expect([scoreDigits(42), scoreDigits(-5), scoreDigits(1234)]).toEqual(["042", "-05", "1234"]);
  });

  it("writes a countdown's seconds as minutes and seconds", () => {
    expect([minutesAndSeconds(0), minutesAndSeconds(7), minutesAndSeconds(90), minutesAndSeconds(600)]).toEqual(["0:00", "0:07", "1:30", "10:00"]);
  });

  it("writes levels and changes in dB to a tenth, with the language's decimal mark", () => {
    const levels = (lang: "cs" | "en") => [2.46, -18.34, 0, -0.01].map((value) => decibels(value, true, lang));
    expect(levels("en")).toEqual(["+2.5", "-18.3", "0.0", "0.0"]);
    expect(levels("cs")).toEqual(["+2,5", "-18,3", "0,0", "0,0"]);
    expect([decibels(3, false, "en"), decibels(-0.01, false, "cs"), decibels(-3.24, false, "cs")]).toEqual(["3.0", "0,0", "-3,2"]);
  });

  it("writes seconds with the language's decimal mark, and with a point for files", () => {
    expect([seconds(1250, 2, "cs"), seconds(1250, 2, "en"), seconds(2400, 1, "cs"), seconds(12_345_600, 1, "cs")]).toEqual(["1,25", "1.25", "2,4", "12345,6"]);
    expect(seconds(1250, 2)).toBe("1.25");
  });

  it("writes sizes on disk with the language's decimal mark", () => {
    expect([diskSize(12.5 * 1024 ** 3, "cs"), diskSize(12.5 * 1024 ** 3, "en")]).toEqual(["12,5 GB", "12.5 GB"]);
    expect([diskSize(750 * 1024 ** 2, "cs"), diskSize(750 * 1024 ** 2, "en")]).toEqual(["750 MB", "750 MB"]);
  });

  it("writes times in a track to a tenth of a second", () => {
    expect([trackTime(0), trackTime(75_500), trackTime(59_960), trackTime(3_723_000)]).toEqual(["0:00.0", "1:15.5", "1:00.0", "1:02:03.0"]);
  });

  it("reads times typed in any of the usual ways", () => {
    for (const text of ["75", "1:15", "0:01:15", " 1:15.0 ", "75,0"]) expect(parseTrackTime(text), text).toBe(75_000);
    expect(parseTrackTime("1:15.5")).toBe(75_500);
    expect(parseTrackTime(trackTime(3_723_400))).toBe(3_723_400);
    for (const text of ["", "abc", "1:2:3:4", "-5", "1.5:00", "1:", ":15"]) expect(parseTrackTime(text), text).toBeNull();
  });

  it("takes a file's name from its path on any system", () => {
    expect([fileName("C:\\Kvizy\\pub.quiz"), fileName("/home/q/pub.quiz"), fileName("\\\\server\\q/pub.quiz"), fileName("pub.quiz")]).toEqual(Array(4).fill("pub.quiz"));
  });
});

describe("charCount and firstChars", () => {
  it("count and cut characters as quiz-core does, never half an emoji", () => {
    expect(charCount("Žluťoučký")).toBe(9);
    expect(charCount("🎉🎉")).toBe(2);
    expect(firstChars("🎉🎉🎉", 2)).toBe("🎉🎉");
    expect(firstChars("abc", 5)).toBe("abc");
  });
});
