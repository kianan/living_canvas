import { deleted, deletionPreview } from "../shared/me";

export function deletionControls(
  section: HTMLElement,
  token: () => string | undefined,
  locked: () => boolean,
  reset: () => void,
  finish: () => void,
) {
  const links = document.createElement("div");
  links.className = "account-links";
  links.hidden = true;
  const privacy = document.createElement("a");
  privacy.href = "/privacy/";
  privacy.textContent = "Privacy";
  const open = document.createElement("button");
  open.type = "button";
  open.textContent = "Delete my data";
  const hint = document.createElement("span");
  hint.textContent = "Turn Protect off first to delete data.";
  function signedIn(visible: boolean) {
    links.hidden = !visible;
    if (visible) {
      links.replaceChildren(privacy, open, hint);
      protect();
    } else links.replaceChildren();
  }

  let previous: ChildNode[] | undefined;
  let busy = false;
  function close() {
    if (!previous || busy) return;
    section.replaceChildren(...previous);
    previous = undefined;
  }
  function protect() {
    open.hidden = locked();
    hint.hidden = !open.hidden;
    if (open.hidden) close();
  }

  open.onclick = async () => {
    const access = token();
    if (locked() || !access || previous) return;
    reset();
    previous = [...section.childNodes];
    const title = document.createElement("h3");
    title.className = "settings-label";
    title.textContent = "Delete my data?";
    const status = document.createElement("span");
    status.setAttribute("role", "status");
    status.textContent = "Counting aquariums and drawings…";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "settings-fullscreen-button";
    cancel.textContent = "Cancel";
    cancel.onclick = () => {
      close();
      open.focus();
    };
    section.replaceChildren(title, status, cancel);
    cancel.focus();
    try {
      const response = await fetch("/api/me?deletion", {
        headers: { Authorization: "Bearer " + access },
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) throw new Error();
      const summary = deletionPreview.parse(await response.json());
      if (!section.contains(status) || locked()) return;
      const { aquariums, drawings, protected: kept } = summary;
      status.textContent = `This deletes ${aquariums} aquarium${aquariums === 1 ? "" : "s"} with ${drawings} drawing${drawings === 1 ? "" : "s"}. It can't be undone.`;
      if (kept)
        status.append(
          kept === 1
            ? " 1 protected aquarium stays, and is no longer in your account."
            : ` ${kept} protected aquariums stay, and are no longer in your account.`,
        );
      const note = document.createElement("span");
      const contact = document.createElement("a");
      contact.href = "/privacy/";
      contact.textContent = "Write to us to remove them.";
      note.append(
        "Your Google sign-in details (e-mail, name) are kept, because another app of ours may use them. ",
        contact,
      );
      const label = document.createElement("label");
      label.className = "settings-field";
      const input = document.createElement("input");
      input.className = "settings-input";
      input.autocomplete = "off";
      input.spellcheck = false;
      label.append("Type DELETE to confirm", input);
      const actions = document.createElement("div");
      actions.className = "account-confirm";
      const confirm = document.createElement("button");
      confirm.type = "button";
      confirm.className = "settings-danger-button";
      confirm.textContent = open.textContent;
      confirm.disabled = true;
      input.oninput = () => {
        confirm.disabled = input.value !== "DELETE";
      };
      actions.append(cancel, confirm);
      section.append(note, label, actions);
      input.focus();
      confirm.onclick = async () => {
        const current = token();
        if (
          !current ||
          locked() ||
          busy ||
          !section.contains(input) ||
          input.value !== "DELETE"
        )
          return;
        busy = true;
        cancel.disabled = confirm.disabled = input.disabled = true;
        status.textContent = "Deleting your data…";
        let changed = false;
        try {
          const result = await fetch("/api/me", {
            method: "DELETE",
            headers: {
              Authorization: "Bearer " + current,
              "If-Match": summary.version,
            },
            signal: AbortSignal.timeout(60000),
          });
          changed = result.status === 412;
          if (!result.ok) throw new Error();
          deleted.parse(await result.json());
        } catch {
          busy = false;
          status.textContent = changed
            ? "Your aquariums changed. Nothing was deleted. Check the new totals before trying again."
            : "Couldn't finish deleting your data. Some drawings or aquariums may already be gone.";
          cancel.disabled = false;
          const retry = document.createElement("button");
          retry.className = cancel.className;
          retry.textContent = "Try again";
          retry.onclick = () => {
            close();
            open.click();
          };
          section.replaceChildren(title, status, cancel, retry);
          if (locked() || !token()) close();
          return;
        }
        busy = false;
        close();
        finish();
      };
    } catch {
      status.textContent =
        "Couldn't count your data. Nothing was deleted. Try again.";
    }
  };
  return { links, signedIn, close, protect, pending: () => busy };
}
