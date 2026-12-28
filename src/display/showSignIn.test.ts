import { afterEach, expect, test, vi } from "vitest";
import { signInShown } from "./showSignIn";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("sign-in is shown by default in both builds", () => {
  for (const fake of [false, true]) {
    vi.stubGlobal("__LC_FAKE_API__", fake);
    expect(signInShown({ getItem: () => null })).toBe(true);
    expect(signInShown({ getItem: () => "0" })).toBe(!fake);
  }
});

test("sign-in can still be hidden even in the pretend build", () => {
  vi.stubGlobal("__LC_FAKE_API__", true);
  expect(signInShown({ getItem: () => null }, false)).toBe(false);
  expect(signInShown({ getItem: () => "0" }, false)).toBe(false);
});

test("only the pretend build honors the sign-in override", () => {
  const storage = {
    getItem: (key: string) => (key === "lc.test.showSignIn" ? "1" : null),
  };
  vi.stubGlobal("__LC_FAKE_API__", false);
  expect(signInShown(storage, false)).toBe(false);
  vi.stubGlobal("__LC_FAKE_API__", true);
  expect(signInShown(storage, false)).toBe(true);
});

test("blocked storage preserves the sign-in setting", () => {
  vi.stubGlobal("__LC_FAKE_API__", true);
  const storage = {
    getItem() {
      throw new Error("Storage blocked");
    },
  };
  expect(signInShown(storage)).toBe(true);
  expect(signInShown(storage, false)).toBe(false);
});
