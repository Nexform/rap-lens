// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from "vitest";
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

  it("renders what the host sends as a flow map", () => {
    receive({
      type: "flowMap",
      result: {
        findings: [],
        graph: {
          schemaVersion: 1,
          uri: "z_x.bdef.asbdef",
          implementationType: "managed",
          draft: false,
          collaborativeDraft: false,
          strict: true,
          supported: true,
          entities: [],
          edges: [],
        },
      },
    });
    expect(document.getElementById("app")?.textContent).toContain("No entity found yet");
  });
});
