import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { themeManifestSchema, type ThemeManifest } from "../shared/types";
import { DEFAULT_SENT_MESSAGE, resolveSentMessage } from "./sentMessage";

const THEME_PATH = join(
  fileURLToPath(new URL("../../public/themes/aquarium", import.meta.url)),
  "theme.json",
);

const EXPECTED_SENTENCES: Record<string, string> = {
  "fish-puffer": "Your pufferfish is swimming! 🐡",
  "fish-angel": "Your angelfish is swimming! 🐠",
  "fish-shark": "Your shark is swimming! 🦈",
  turtle: "Your sea turtle is swimming! 🐢",
  jellyfish: "Your jellyfish is floating! 🫧",
  octopus: "Your octopus is swimming! 🐙",
  seahorse: "Your seahorse is bobbing! 🌊",
  crab: "Your crab is walking! 🦀",
  clownfish: "Your clownfish is swimming! 🐠",
  boxfish: "Your boxfish is swimming! 📦",
  parrotfish: "Your parrotfish is swimming! 🐠",
  cuttlefish: "Your cuttlefish is gliding! 🦑",
  "leaf-sheep": "Your leaf sheep is crawling! 🍃",
  "sea-bunny": "Your sea bunny is crawling! 🐰",
  "garden-eels": "Your garden eels are waving! 👋",
  "blue-whale": "Your blue whale is swimming! 🐋",
  "whale-shark": "Your whale shark is swimming! 🦈",
  hammerhead: "Your hammerhead is swimming! 🦈",
  "manta-ray": "Your manta ray is flying! 🌊",
  dolphin: "Your dolphin is swimming! 🐬",
  "giant-jellyfish": "Your giant jellyfish is floating! 🫧",
  "blacktip-shark": "Your blacktip shark is swimming! 🦈",
  "mola-mola": "Your mola mola is gliding! 🌊",
  tuna: "Your tuna is swimming! 🐟",
};

async function loadAquarium(): Promise<ThemeManifest> {
  const raw = await readFile(THEME_PATH, "utf8");
  return themeManifestSchema.parse(JSON.parse(raw));
}

const BASE_MANIFEST = {
  name: "aquarium",
  title: "Aquarium",
  background: { top: "#1b7fbd", bottom: "#08294d" },
  maxOnScreen: 30,
  motion: "swim",
  templates: ["fish-basic", "crab"],
};

describe("aquarium sentMessages", () => {
  it("has a sentence for every template except fish-basic, and none for unknown ids", async () => {
    const theme = await loadAquarium();
    const sentMessages = theme.sentMessages ?? {};

    const expectedIds = theme.templates.filter((id) => id !== "fish-basic");
    expect(Object.keys(sentMessages).sort()).toEqual([...expectedIds].sort());
    for (const id of expectedIds) {
      expect(sentMessages[id]?.length ?? 0).toBeGreaterThan(0);
    }
    expect(sentMessages["fish-basic"]).toBeUndefined();
    expect(sentMessages["not-an-animal"]).toBeUndefined();
  });

  it("uses the sentences from the ticket, word for word", async () => {
    const theme = await loadAquarium();
    expect(theme.sentMessages).toEqual(EXPECTED_SENTENCES);
  });
});

describe("resolveSentMessage", () => {
  it("returns the sentence of the animal that was sent", async () => {
    const theme = await loadAquarium();
    expect(resolveSentMessage("crab", theme.sentMessages)).toBe(
      "Your crab is walking! 🦀",
    );
    expect(resolveSentMessage("garden-eels", theme.sentMessages)).toBe(
      "Your garden eels are waving! 👋",
    );
  });

  it("falls back to the fish sentence for fish-basic, unknown ids and a missing record", async () => {
    const theme = await loadAquarium();
    expect(DEFAULT_SENT_MESSAGE).toBe("Your fish is swimming! 🐟");
    expect(resolveSentMessage("fish-basic", theme.sentMessages)).toBe(
      DEFAULT_SENT_MESSAGE,
    );
    expect(resolveSentMessage("not-an-animal", theme.sentMessages)).toBe(
      DEFAULT_SENT_MESSAGE,
    );
    expect(resolveSentMessage("crab", undefined)).toBe(DEFAULT_SENT_MESSAGE);
  });
});

describe("themeManifestSchema sentMessages", () => {
  it("accepts a theme without sentMessages", () => {
    const parsed = themeManifestSchema.safeParse(BASE_MANIFEST);
    expect(parsed.success).toBe(true);
  });

  it("accepts a theme with sentMessages", () => {
    const parsed = themeManifestSchema.safeParse({
      ...BASE_MANIFEST,
      sentMessages: { crab: "Your crab is walking! 🦀" },
    });
    expect(parsed.success).toBe(true);
  });

  it("refuses an empty sentence", () => {
    const parsed = themeManifestSchema.safeParse({
      ...BASE_MANIFEST,
      sentMessages: { crab: "" },
    });
    expect(parsed.success).toBe(false);
  });
});
