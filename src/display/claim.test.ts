import { afterEach, expect, it, vi } from "vitest";
import { newId } from "../shared/id";
import type { Drawing } from "../shared/types";
import { DisplayTankSync } from "./tankSync";
import { registerTank } from "./registerTank";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("keeps the current tank receiving drawings while a claim stalls and after it fails", async () => {
  const id = newId();
  const key = newId();
  const storage = {
    getItem: () => JSON.stringify({ key, retry: false }),
    setItem: vi.fn(),
  };
  let fail!: () => void;
  const pending = new Promise<Response>((_, reject) => {
    fail = () => reject(new Error("offline"));
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(() => pending),
  );
  let arrive!: (drawing: Drawing) => void;
  const unsubscribe = vi.fn();
  const sync = new DisplayTankSync(() => ({
    list: async () => [],
    subscribe: (_, onDrawing) => {
      arrive = onDrawing;
      return unsubscribe;
    },
    submit: async () => {
      throw new Error("unused");
    },
  }));
  const visible: string[] = [];
  sync.attachTarget({
    async addDrawing(d) {
      visible.push(d.id);
    },
    clear() {
      visible.length = 0;
    },
  });
  sync.connect(id);
  const receive = (name: string) =>
    arrive({
      id: name,
      sessionId: id,
      imageUrl: "data:image/png;base64,AAAA",
      templateId: "fish-basic",
      createdAt: new Date().toISOString(),
    });
  receive("before");
  const claim = registerTank(storage, id, false, "pretend-access");
  expect(fetch).toHaveBeenCalledOnce();
  receive("during");
  expect(visible).toEqual(["before", "during"]);
  fail();
  expect(await claim).toBeUndefined();
  receive("after");
  expect(visible).toEqual(["before", "during", "after"]);
  expect(unsubscribe).not.toHaveBeenCalled();
  expect(storage.setItem).not.toHaveBeenCalled();
  sync.dispose();
});
