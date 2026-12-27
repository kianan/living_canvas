import { AuthClient, type Session } from "@supabase/supabase-js";
import { me } from "../shared/me";

declare const __LC_FAKE_API__: boolean;
const failure = "Couldn't sign in. Try again.";
const key = "lc.auth";

function createAuth() {
  const url = __LC_FAKE_API__
    ? location.origin
    : import.meta.env.VITE_SUPABASE_URL ||
      import.meta.env.NEXT_PUBLIC_SUPABASE_URL;
  const apikey = __LC_FAKE_API__
    ? "pretend"
    : import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      import.meta.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !apikey) throw new Error("Account unavailable");
  return new AuthClient({
    url: url.replace(/\/$/, "") + "/auth/v1",
    headers: { apikey },
    flowType: "pkce",
    detectSessionInUrl: false,
    storageKey: key,
    persistSession: true,
    autoRefreshToken: true,
  });
}

export function mountAccount(
  section: HTMLElement,
  callback: { code: string | null; flowId?: string } | null,
  showSignIn: boolean,
  newTank: () => Promise<void>,
  isProtected: () => boolean,
) {
  section.className = "settings-field settings-account";
  const title = document.createElement("h3");
  title.className = "settings-label";
  title.textContent = "Account";
  const details = document.createElement("span");
  const action = document.createElement("button");
  action.type = "button";
  action.className = "settings-fullscreen-button";
  const message = document.createElement("span");
  message.setAttribute("role", "status");
  section.replaceChildren(title, details, action, message);

  let auth: ReturnType<typeof createAuth> | undefined;
  let confirming = false;
  function reset() {
    if (confirming) action.textContent = "Sign out";
    confirming = false;
  }
  function guest(error = "") {
    reset();
    if (!showSignIn) {
      section.hidden = true;
      action.disabled = true;
      return;
    }
    details.textContent = "For grown-ups. Children don't need an account.";
    message.textContent = error;
    message.hidden = !error;
    action.textContent = "Sign in with Google";
    action.disabled = false;
    action.onclick = async () => {
      action.disabled = true;
      try {
        if (!auth || !navigator.onLine) throw new Error();
        const { error } = await auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo: location.origin + "/display/" },
        });
        if (error) throw error;
      } catch {
        guest(failure);
      }
    };
  }

  function signedIn(session: Session, plan?: string) {
    section.hidden = false;
    const metadata = session.user.user_metadata;
    const name: unknown =
      metadata?.given_name || metadata?.full_name || metadata?.name;
    const first = typeof name === "string" ? name.trim().split(/\s+/)[0] : "";
    details.textContent = [first || session.user.email, plan]
      .filter(Boolean)
      .join(" · ");
    message.hidden = !!plan;
    message.textContent = plan ? "" : failure;
    action.disabled = false;
    action.textContent = "Sign out";
    action.onclick = () => {
      // A protected screen keeps its aquarium: signing out only signs out.
      const keepsTank = isProtected();
      if (!confirming && !keepsTank) {
        confirming = true;
        action.textContent = "Tap again: this aquarium leaves the screen";
        return;
      }
      action.disabled = true;
      if (!keepsTank) void newTank();
      void auth?.signOut({ scope: "local" });
    };
  }

  async function restore() {
    let session: Session | null = null;
    try {
      auth = createAuth();
      auth.onAuthStateChange((event) => {
        if (event === "SIGNED_OUT") guest();
      });
      if (callback && !callback.code) return guest(failure);
      const result = callback?.code
        ? await auth.exchangeCodeForSession(callback.code, {
            flowId: callback.flowId,
          })
        : await auth.getSession();
      session = result.data.session;
      if (!session) return guest(callback ? failure : "");
      const response = await fetch("/api/me", {
        headers: { Authorization: "Bearer " + session.access_token },
        signal: AbortSignal.timeout(10000),
      });
      if (response.status === 401) {
        void auth.signOut({ scope: "local" });
        return guest();
      }
      if (!response.ok) throw new Error();
      const { plan } = me.parse(await response.json());
      signedIn(session, plan === "premium" ? "Premium" : "Member");
    } catch {
      if (session && showSignIn) signedIn(session);
      else guest(failure);
    }
  }

  guest();
  action.disabled = true;
  void restore();
  return reset;
}
