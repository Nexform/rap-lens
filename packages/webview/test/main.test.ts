// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { HostMessage } from "../src/messages";

/** The bridge to the IDE: what main.ts sends to the host and what it does with the host's messages. */
describe("host bridge", () => {
  const sent: string[] = [];
  const receive = (message: unknown) => window.rapLensReceive?.(message as HostMessage);

  beforeAll(async () => {
    document.body.innerHTML = '<div id="app"></div>';
    window.rapLensHost = (json) => void sent.push(json);
    // jsdom has no media queries: a system in dark mode.
    window.matchMedia = () =>
      ({ matches: true, addEventListener: () => undefined }) as unknown as MediaQueryList;
    await import("../src/main");
  });

  it("announces itself and waits for a behavior definition", () => {
    expect(sent).toEqual([JSON.stringify({ type: "ready" })]);
    expect(document.getElementById("app")?.textContent).toContain("Open a behavior definition");
  });

  it("follows the system theme until the IDE names one", () => {
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    receive({ type: "theme", dark: false });
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("shows the text of the host and ignores what it does not know", () => {
    receive({ type: "empty", text: "The language server did not start." });
    expect(document.getElementById("app")?.textContent).toBe("The language server did not start.");
    receive({ type: "somethingNew" });
    receive(null);
    expect(document.getElementById("app")?.textContent).toBe("The language server did not start.");
  });

  const flowMap = (uri: string) => ({
    type: "flowMap",
    result: {
      findings: [],
      graph: {
        schemaVersion: 2,
        uri,
        implementationType: "managed",
        draft: false,
        collaborativeDraft: false,
        strict: true,
        entities: [],
        edges: [],
      },
    },
  });

  it("renders what the host sends as a flow map", () => {
    receive(flowMap("z_x.bdef.asbdef"));
    expect(document.getElementById("app")?.textContent).toContain("No entity found yet");
  });

  it("says that it is reading, unless the answer is quick or the map is already there", () => {
    vi.useFakeTimers();
    const text = () => document.getElementById("app")?.textContent;
    receive(flowMap("z_x.bdef.asbdef"));
    receive({ type: "loading", uri: "z_x.bdef.asbdef" });
    vi.advanceTimersByTime(1000);
    expect(text()).toContain("No entity found yet");

    receive({ type: "loading", uri: "z_y.bdef.asbdef" });
    vi.advanceTimersByTime(100);
    expect(text()).toContain("No entity found yet");
    vi.advanceTimersByTime(1000);
    expect(text()).toContain("Reading the behavior definition");
    receive(flowMap("z_y.bdef.asbdef"));
    expect(text()).toContain("No entity found yet");

    receive({ type: "loading", uri: "z_x.bdef.asbdef" });
    receive(flowMap("z_x.bdef.asbdef"));
    vi.advanceTimersByTime(1000);
    expect(text()).toContain("No entity found yet");
    vi.useRealTimers();
  });
});
