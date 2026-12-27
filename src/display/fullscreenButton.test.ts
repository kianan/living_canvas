import { afterEach, describe, expect, it, vi } from "vitest";
import { createFullscreenButton, fullscreenLabel } from "./fullscreenButton";
import { toggleFullscreen } from "./pointerHide";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("display fullscreen", () => {
  it("labels the action for both fullscreen states", () => {
    expect(fullscreenLabel(false)).toBe("Full screen");
    expect(fullscreenLabel(true)).toBe("Exit full screen");
  });

  it.each([{}, { fullscreenEnabled: false, webkitFullscreenEnabled: false }])(
    "does not create a button when fullscreen is unavailable (%j)",
    (availability) => {
      const createElement = vi.fn();
      vi.stubGlobal("document", { ...availability, createElement });

      expect(createFullscreenButton(vi.fn())).toBeNull();
      expect(createElement).not.toHaveBeenCalled();
    },
  );

  it("toggles fullscreen on and off with only the WebKit API", async () => {
    const fakeElement = {} as Element;
    const doc = {
      webkitFullscreenEnabled: true,
      webkitFullscreenElement: null as Element | null,
      webkitExitFullscreen() {
        this.webkitFullscreenElement = null;
      },
      documentElement: {
        webkitRequestFullscreen() {
          expect(this).toBe(doc.documentElement);
          doc.webkitFullscreenElement = fakeElement;
        },
      },
    };

    await toggleFullscreen(doc);
    expect(doc.webkitFullscreenElement).toBe(fakeElement);
    await toggleFullscreen(doc);
    expect(doc.webkitFullscreenElement).toBeNull();
  });

  it("updates a WebKit button on fullscreen changes until disposal", () => {
    const button = Object.assign(new EventTarget(), {
      dataset: {},
      textContent: "",
    });
    const doc = Object.assign(new EventTarget(), {
      fullscreenEnabled: false,
      webkitFullscreenEnabled: true,
      webkitFullscreenElement: null as Element | null,
      createElement: () => button,
    });
    vi.stubGlobal("document", doc);

    const fullscreen = createFullscreenButton(vi.fn());
    expect(fullscreen?.button.textContent).toBe("Full screen");

    doc.webkitFullscreenElement = {} as Element;
    doc.dispatchEvent(new Event("webkitfullscreenchange"));
    expect(fullscreen?.button.textContent).toBe("Exit full screen");

    fullscreen?.dispose();
    doc.webkitFullscreenElement = null;
    doc.dispatchEvent(new Event("webkitfullscreenchange"));
    expect(fullscreen?.button.textContent).toBe("Exit full screen");
  });
});
