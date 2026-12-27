import { afterEach, expect, it, vi } from "vitest";
import { registerTank } from "./registerTank";
import { newId } from "../shared/id";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("never registers an adopted link and retries a failed new tank only at the next start", async () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => {
      values.set(k, v);
    },
  };
  const send = vi.fn<typeof fetch>().mockRejectedValue(new Error("offline"));
  vi.stubGlobal("fetch", send);
  const s = newId();
  await registerTank(storage, s, false);
  expect(send).not.toHaveBeenCalled();
  await registerTank(storage, s, true);
  expect(send).toHaveBeenCalledTimes(1);
  await registerTank(storage, s, false);
  await registerTank(storage, s, false);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[0]).toEqual(send.mock.calls[1]);
  await registerTank(
    {
      ...storage,
      setItem() {
        throw new Error("quota");
      },
    },
    newId(),
    true,
  );
  expect(send).toHaveBeenCalledTimes(2);
});
