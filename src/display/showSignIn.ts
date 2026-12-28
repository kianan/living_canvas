declare const __LC_FAKE_API__: boolean;

// Google now shows “Living Canvas”. Set this to false to hide the button again.
const SHOW_SIGN_IN: boolean = true;

export function signInShown(
  storage: Pick<Storage, "getItem">,
  enabled = SHOW_SIGN_IN,
): boolean {
  if (!__LC_FAKE_API__) return enabled;
  try {
    const override = storage.getItem("lc.test.showSignIn");
    if (override === "0") return false;
    if (override === "1") return true;
  } catch {
    // Blocked storage leaves the build setting in effect.
  }
  return enabled;
}
