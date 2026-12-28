import { AuthClient, type Session } from "@supabase/supabase-js";
import { me } from "../shared/me";
import type { SessionStorage } from "../shared/session";
import { deletionControls } from "./deleteData";
import { registerTank } from "./registerTank";
import { rememberSignInTank } from "./showSignIn";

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
  storage: SessionStorage,
  current: () => string,
  openTank: (id: string) => void,
  refreshPlan: () => void,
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
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = action.className;
  toggle.textContent = "My aquariums";
  const list = document.createElement("div");
  list.className = "settings-field aquarium-list";
  list.setAttribute("role", "group");
  list.setAttribute("aria-label", "My aquariums");
  const deletion = deletionControls(
    section,
    () => active?.access_token,
    isProtected,
    reset,
    () => {
      guest();
      void newTank();
      void auth?.signOut({ scope: "local" });
    },
  );
  section.replaceChildren(
    title,
    details,
    action,
    deletion.links,
    message,
    toggle,
    list,
  );

  let active: Session | null = null;
  let revision = 0;
  let listRequest = 0;
  function collapse() {
    listRequest++;
    toggle.setAttribute("aria-expanded", "false");
    list.hidden = true;
    list.replaceChildren();
  }
  function protect() {
    deletion.protect();
    const locked = isProtected();
    const hint = list.querySelector("span");
    if (hint) hint.hidden = !locked;
    for (const row of list.querySelectorAll("button")) row.disabled = locked;
  }
  async function accountData(session: Session) {
    const response = await fetch("/api/me", {
      headers: { Authorization: "Bearer " + session.access_token },
      signal: AbortSignal.timeout(10000),
    });
    if (response.status === 401 && active === session) {
      void auth?.signOut({ scope: "local" });
      guest();
    }
    if (!response.ok) throw new Error();
    return me.parse(await response.json());
  }

  toggle.onclick = async () => {
    if (!list.hidden) return collapse();
    if (!active) return;
    const version = ++listRequest;
    toggle.setAttribute("aria-expanded", "true");
    list.hidden = false;
    list.textContent = "Loading…";
    try {
      const { tanks } = await accountData(active);
      if (version !== listRequest || list.hidden) return;
      const hint = document.createElement("span");
      hint.textContent = "Turn off Protect this aquarium first.";
      list.replaceChildren(hint);
      if (!tanks.length) list.append("No saved aquariums yet.");
      for (const tank of tanks) {
        const row = document.createElement("button");
        row.type = "button";
        row.className = action.className;
        const date = new Date(tank.createdAt).toLocaleString(undefined, {
          dateStyle: "medium",
          timeStyle: "short",
        });
        const count =
          tank.count + (tank.count === 1 ? " drawing" : " drawings");
        const here = tank.id === current();
        row.textContent = date + " · " + count;
        if (here) {
          row.setAttribute("aria-current", "true");
          row.append(document.createElement("br"), "open now");
        }
        row.onclick = () => {
          if (!isProtected() && active && version === listRequest)
            openTank(tank.id);
        };
        list.append(row);
      }
      protect();
    } catch {
      if (version === listRequest)
        list.textContent = "Couldn't load aquariums. Try again.";
    }
  };

  async function change(fresh: boolean) {
    const session = active;
    const id = current();
    if (!session || deletion.pending()) {
      await registerTank(storage, id, fresh);
      refreshPlan();
      return;
    }
    reset();
    const version = ++revision;
    toggle.disabled = true;
    message.hidden = true;
    const owned = await registerTank(storage, id, fresh, session.access_token);
    if (version !== revision) return;
    refreshPlan();
    toggle.hidden = false;
    toggle.disabled = false;
    message.hidden = false;
    message.textContent =
      owned === undefined
        ? "Couldn't check this aquarium. Try again."
        : owned
          ? "Saved to your account"
          : "This aquarium isn't in your account";
  }

  let auth: ReturnType<typeof createAuth> | undefined;
  let confirming = false;
  function reset() {
    deletion.close();
    collapse();
    if (confirming) action.textContent = "Sign out";
    confirming = false;
  }
  function guest(error = "") {
    deletion.signedIn(false);
    active = null;
    revision++;
    toggle.hidden = true;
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
        rememberSignInTank(current());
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
    deletion.signedIn(true);
    const metadata = session.user.user_metadata;
    const name: unknown =
      metadata?.given_name || metadata?.full_name || metadata?.name;
    const first = typeof name === "string" ? name.trim().split(/\s+/)[0] : "";
    details.textContent = [first || session.user.email, plan]
      .filter(Boolean)
      .join(" · ");
    if (!plan) {
      message.hidden = false;
      message.textContent = failure;
    }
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
      deletion.signedIn(false);
      active = null;
      revision++;
      collapse();
      toggle.hidden = true;
      if (!keepsTank) void newTank();
      void auth?.signOut({ scope: "local" });
    };
  }

  async function restore() {
    let session: Session | null = null;
    try {
      auth = createAuth();
      auth.onAuthStateChange((event, next) => {
        if (event === "TOKEN_REFRESHED" && active) active = next;
        if (event === "SIGNED_OUT") {
          guest();
          refreshPlan();
        }
      });
      if (callback && !callback.code) return guest(failure);
      const result = callback?.code
        ? await auth.exchangeCodeForSession(callback.code, {
            flowId: callback.flowId,
          })
        : await auth.getSession();
      session = result.data.session;
      if (!session) return guest(callback ? failure : "");
      active = session;
      void change(false);
      const { plan } = await accountData(session);
      if (!active) return;
      signedIn(session, plan === "premium" ? "Premium" : "Member");
    } catch {
      if (session && active) signedIn(session);
      else if (session) return;
      else guest(failure);
    }
  }

  guest();
  action.disabled = true;
  void restore();
  return { reset, protect, change };
}
