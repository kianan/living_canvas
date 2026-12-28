import { isValidSessionId } from "../shared/session";

declare const __LC_FAKE_API__: boolean;

// localStorage is shared across tabs. Only carry this tab's public id
// through the Google redirect, never the tank key.
const pendingTank = "lc.signInTank";

export function rememberSignInTank(id: string): void {
  try {
    sessionStorage.setItem(pendingTank, id);
  } catch {
    // The display can still use its usual stored aquarium.
  }
}

export function takeSignInTank(): string | null {
  try {
    const id = sessionStorage.getItem(pendingTank);
    sessionStorage.removeItem(pendingTank);
    return id && isValidSessionId(id) ? id : null;
  } catch {
    return null;
  }
}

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
