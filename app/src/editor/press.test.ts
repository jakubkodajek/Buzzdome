// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { elementAtPoint } from "./elements";

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/** A free layout with a heading, and over it an empty picture box and a text box whose one line is at y 100 to 130. */
function freeSlide() {
  document.body.innerHTML = `<div class="stage"><div class="free-slide">
    <div class="free-box free-title" data-element="title"><div class="free-fit"><h1 class="slide-title" id="title">Ahoj</h1></div></div>
    <div class="free-box free-media" id="media"></div>
    <div class="free-box free-text-box" data-element="item-3"><div class="free-fit" id="box"><p class="slide-text free-text" id="text">Text</p></div></div>
    <div class="free-box free-picture" data-element="item-4"><img id="img" /></div>
  </div></div>`;
  // Each text draws one line: the heading's at y 0 to 60, the text box's at y 100 to 130.
  const lines: Record<string, DOMRect> = { title: new DOMRect(0, 0, 300, 60), text: new DOMRect(0, 100, 200, 30) };
  vi.spyOn(document, "createRange").mockImplementation(() => {
    let node: Node | null = null;
    return {
      selectNodeContents: (n: Node) => (node = n),
      getClientRects: () => [lines[(node as Element).id]],
    } as unknown as Range;
  });
  const $ = (id: string) => document.getElementById(id)!;
  return { $, stage: document.querySelector(".stage")!, slide: document.querySelector(".free-slide")! };
}

describe("a press on the canvas", () => {
  it("goes through the empty part of a text box and an empty picture box to the heading behind them", () => {
    const { $, stage } = freeSlide();
    const stack = [$("text"), $("box"), $("box").parentElement!, $("media"), $("title"), $("title").parentElement!.parentElement!, stage];
    expect(elementAtPoint(stack, 50, 30)).toBe("title");
  });

  it("picks the text box where it draws its text", () => {
    const { $, stage } = freeSlide();
    const stack = [$("text"), $("box"), $("box").parentElement!, $("title"), stage];
    expect(elementAtPoint(stack, 50, 110)).toBe("item-3");
  });

  it("picks the box where nothing behind it is drawn, the free layout itself being nothing drawn", () => {
    const { $, stage, slide } = freeSlide();
    expect(elementAtPoint([$("box"), $("box").parentElement!, stage], 50, 300)).toBe("item-3");
    expect(elementAtPoint([$("box"), $("box").parentElement!, slide, stage], 50, 300)).toBe("item-3");
  });

  it("picks a picture where it is drawn, over a heading", () => {
    const { $, stage } = freeSlide();
    expect(elementAtPoint([$("img"), $("img").parentElement!, $("title"), stage], 50, 30)).toBe("item-4");
  });

  it("is the slide off every part", () => {
    const { stage } = freeSlide();
    expect(elementAtPoint([stage], 5, 5)).toBe("slide");
    expect(elementAtPoint([], 5, 5)).toBe("slide");
  });

  it("keeps the selected object where its frame is empty, over a heading", () => {
    const { $, stage } = freeSlide();
    const stack = [$("box"), $("box").parentElement!, $("title"), $("title").parentElement!.parentElement!, stage];
    expect(elementAtPoint(stack, 50, 30, "item-3")).toBe("item-3");
  });

  it("picks what is drawn over the selected object, not the selected one", () => {
    const { $, stage } = freeSlide();
    const stack = [$("text"), $("box"), $("box").parentElement!, $("title"), $("title").parentElement!.parentElement!, stage];
    expect(elementAtPoint(stack, 50, 110, "title")).toBe("item-3");
    // Where the box draws nothing, the selected heading under it keeps the press.
    expect(elementAtPoint(stack, 50, 30, "title")).toBe("title");
  });
});
