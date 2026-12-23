import { describe, expect, it } from "vitest";
import {
  addSuggestedName,
  createNameSuggestionsStore,
  localDayKey,
  MAX_NAME_SUGGESTIONS,
  NAME_SUGGESTIONS_STORAGE_KEY,
  parseStoredSuggestions,
  removeSuggestedName,
  type SuggestionsStorage,
} from "./nameSuggestions";

function createMemoryStorage(): SuggestionsStorage & {
  data: Map<string, string>;
} {
  const data = new Map<string, string>();
  return {
    data,
    getItem(key: string): string | null {
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      data.set(key, value);
    },
  };
}

describe("nameSuggestions pure helpers", () => {
  it("formats local calendar day keys", () => {
    expect(localDayKey(new Date(2026, 0, 5, 9, 30))).toBe("2026-01-05");
    expect(localDayKey(new Date(2026, 11, 23, 23, 59))).toBe("2026-12-23");
  });

  it("adds cleaned names most-recent first, deduplicates case-insensitively, and caps at 4", () => {
    expect(MAX_NAME_SUGGESTIONS).toBe(4);

    let list: string[] = [];
    list = addSuggestedName(list, "  Mia  ");
    list = addSuggestedName(list, "Leo");
    list = addSuggestedName(list, "Zoë 🐢");
    list = addSuggestedName(list, "Sam");
    expect(list).toEqual(["Sam", "Zoë 🐢", "Leo", "Mia"]);

    // Adding a 5th drops the oldest ("Mia").
    list = addSuggestedName(list, "Kai");
    expect(list).toEqual(["Kai", "Sam", "Zoë 🐢", "Leo"]);

    // Re-using an existing name (different casing) moves it to the front without duplicating.
    list = addSuggestedName(list, "leo");
    expect(list).toEqual(["leo", "Kai", "Sam", "Zoë 🐢"]);

    // Empty / whitespace / control-only names are ignored.
    expect(addSuggestedName(list, "   ")).toEqual(list);
    expect(addSuggestedName(list, undefined)).toEqual(list);
  });

  it("removes a name case-insensitively without disturbing others", () => {
    expect(removeSuggestedName(["Kai", "Sam", "Zoë 🐢"], "Sam")).toEqual([
      "Kai",
      "Zoë 🐢",
    ]);
    expect(removeSuggestedName(["Kai", "Sam"], "sam")).toEqual(["Kai"]);
    expect(removeSuggestedName(["Kai"], "Other")).toEqual(["Kai"]);
  });

  it("parses stored suggestions only for today and ignores corrupted or stale payloads", () => {
    expect(parseStoredSuggestions(null, "2026-12-23")).toEqual([]);
    expect(parseStoredSuggestions("{bad json", "2026-12-23")).toEqual([]);
    expect(parseStoredSuggestions("[]", "2026-12-23")).toEqual([]);
    expect(
      parseStoredSuggestions(
        JSON.stringify({ day: "2026-12-22", names: ["Mia"] }),
        "2026-12-23",
      ),
    ).toEqual([]);
    expect(
      parseStoredSuggestions(
        JSON.stringify({
          day: "2026-12-23",
          names: ["  Mia ", 42, "mia", "Leo", "Sam", "Kai", "Extra"],
        }),
        "2026-12-23",
      ),
    ).toEqual(["Mia", "Leo", "Sam", "Kai"]);
  });
});

describe("createNameSuggestionsStore", () => {
  it("persists today's suggestions, removes them persistently, and resets on the next day", () => {
    const storage = createMemoryStorage();
    let nowMs = new Date(2026, 5, 10, 10, 0).getTime();

    const store = createNameSuggestionsStore({
      storage,
      now: () => nowMs,
    });

    expect(store.list()).toEqual([]);
    expect(store.add("Mia")).toEqual(["Mia"]);
    expect(store.add("Leo")).toEqual(["Leo", "Mia"]);
    expect(storage.getItem(NAME_SUGGESTIONS_STORAGE_KEY)).not.toBeNull();

    // A new store instance on the same day sees the persisted suggestions.
    const reloaded = createNameSuggestionsStore({
      storage,
      now: () => nowMs,
    });
    expect(reloaded.list()).toEqual(["Leo", "Mia"]);

    // Removing persists across reloads.
    expect(reloaded.remove("Mia")).toEqual(["Leo"]);
    const afterRemove = createNameSuggestionsStore({
      storage,
      now: () => nowMs,
    });
    expect(afterRemove.list()).toEqual(["Leo"]);

    // Advancing to the next local day clears old suggestions.
    nowMs = new Date(2026, 5, 11, 8, 0).getTime();
    expect(afterRemove.list()).toEqual([]);
  });

  it("works in memory without throwing when localStorage is blocked", () => {
    const blockedStorage: SuggestionsStorage = {
      getItem() {
        throw new Error("SecurityError: localStorage blocked");
      },
      setItem() {
        throw new Error("SecurityError: localStorage blocked");
      },
    };
    let nowMs = new Date(2026, 5, 10, 10, 0).getTime();

    const store = createNameSuggestionsStore({
      storage: blockedStorage,
      now: () => nowMs,
    });

    expect(store.list()).toEqual([]);
    expect(store.add("Mia")).toEqual(["Mia"]);
    expect(store.add("Leo")).toEqual(["Leo", "Mia"]);
    expect(store.list()).toEqual(["Leo", "Mia"]);
    expect(store.remove("Mia")).toEqual(["Leo"]);
    expect(store.list()).toEqual(["Leo"]);

    // Next day resets in-memory cache too.
    nowMs = new Date(2026, 5, 11, 9, 0).getTime();
    expect(store.list()).toEqual([]);
  });
});
