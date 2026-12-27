declare const __LC_FAKE_API__: boolean;

// Set to true when Google shows the app's name (member-12).
const SHOW_SIGN_IN: boolean = false;

export function signInShown(storage: Pick<Storage, "getItem">): boolean {
  if (SHOW_SIGN_IN) return true;
  try {
    return __LC_FAKE_API__ && storage.getItem("lc.test.showSignIn") === "1";
  } catch {
    return false;
  }
}
