import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./context", () => ({
  audioContext: () => ({
    sampleRate: 100,
    destination: {},
    createBuffer: (_channels: number, length: number) => {
      const samples = new Float32Array(length);
      return { getChannelData: () => samples };
    },
  }),
}));

const started: { stopped: boolean }[] = [];

function beforeEachStubs() {
  vi.stubGlobal(
    "GainNode",
    class {
      connect() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    "AudioBufferSourceNode",
    class {
      state = { stopped: false };
      connect() {}
      start() {
        started.push(this.state);
      }
      stop() {
        this.state.stopped = true;
      }
    },
  );
}

beforeEach(() => {
  started.length = 0;
  beforeEachStubs();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("keepOutputAwake", () => {
  it("plays one noise for every holder and stops it when the last lets go", async () => {
    const { keepOutputAwake } = await import("./keep-awake");
    const first = keepOutputAwake();
    const second = keepOutputAwake();
    expect(started).toHaveLength(1);
    first();
    first();
    expect(started[0].stopped).toBe(false);
    second();
    expect(started[0].stopped).toBe(true);
    keepOutputAwake()();
    expect(started).toHaveLength(2);
  });

  it("counts no holder when the noise cannot start, so that the next one tries again", async () => {
    const { keepOutputAwake } = await import("./keep-awake");
    vi.stubGlobal(
      "AudioBufferSourceNode",
      class {
        constructor() {
          throw new Error("no audio");
        }
      },
    );
    expect(() => keepOutputAwake()).toThrow("no audio");
    vi.unstubAllGlobals();
    beforeEachStubs();
    const release = keepOutputAwake();
    expect(started).toHaveLength(1);
    release();
    expect(started[0].stopped).toBe(true);
  });
});
