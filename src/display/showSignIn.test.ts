import { afterEach, expect, test, vi } from "vitest";
import { signInShown } from "./showSignIn";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("sign-in is hidden by default even in the pretend build", () => {
  vi.stubGlobal("__LC_FAKE_API__", true);
  expect(signInShown({ getItem: () => null })).toBe(false);
  expect(signInShown({ getItem: () => "0" })).toBe(false);
});

test("only the pretend build honors the sign-in override", () => {
  const storage = {
    getItem: (key: string) => (key === "lc.test.showSignIn" ? "1" : null),
  };
  vi.stubGlobal("__LC_FAKE_API__", false);
  expect(signInShown(storage)).toBe(false);
  vi.stubGlobal("__LC_FAKE_API__", true);
  expect(signInShown(storage)).toBe(true);
});

test("blocked storage leaves sign-in hidden", () => {
  vi.stubGlobal("__LC_FAKE_API__", true);
  expect(
    signInShown({
      getItem() {
        throw new Error("Storage blocked");
      },
    }),
  ).toBe(false);
});
