export function accountLoading(section: HTMLElement) {
  section.className = "settings-field settings-account";
  const title = document.createElement("h3");
  title.className = "settings-label";
  title.textContent = "Account";
  const status = document.createElement("span");
  status.className = "account-loading";
  status.setAttribute("role", "status");
  status.setAttribute("aria-label", "Checking your account");
  status.textContent = "Checking…";
  status.hidden = true;
  section.replaceChildren(title, status);
  window.setTimeout(() => {
    status.hidden = false;
  }, 150);

  return {
    section,
    show(...controls: HTMLElement[]) {
      section.replaceChildren(title, ...controls);
    },
  };
}
