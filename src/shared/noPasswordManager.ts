export function noPasswordManager(
  input: Pick<HTMLInputElement, "setAttribute">,
): void {
  input.setAttribute("autocomplete", "off");
  input.setAttribute("data-lpignore", "true");
  input.setAttribute("data-1p-ignore", "");
  input.setAttribute("data-bwignore", "");
  input.setAttribute("data-form-type", "other");
}
