declare const __LC_FAKE_API__: boolean;

// Google now shows “Living Canvas”. Set this to false to hide the button again.
const SHOW_SIGN_IN: boolean = true;

export function signInShown(
  storage: Pick<Storage, "getItem">,
  enabled = SHOW_SIGN_IN,
): boolean {
  if (enabled) return true;
  try {
    return __LC_FAKE_API__ && storage.getItem("lc.test.showSignIn") === "1";
  } catch {
    return false;
  }
}
