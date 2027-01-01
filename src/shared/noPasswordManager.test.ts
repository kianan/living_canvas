import { expect, test } from "vitest";
import { noPasswordManager } from "./noPasswordManager";

test("name fields ask browsers and password managers to ignore them", () => {
  const attributes: Record<string, string> = {};
  noPasswordManager({
    setAttribute(name, value) {
      attributes[name] = value;
    },
  });

  expect(attributes).toEqual({
    autocomplete: "off",
    "data-lpignore": "true",
    "data-1p-ignore": "",
    "data-bwignore": "",
    "data-form-type": "other",
  });
});
