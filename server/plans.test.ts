import { describe, expect, it } from "vitest";
import { createMemoryMembershipStore } from "./membershipStore.js";
import { planOfTank, type PlanInputs } from "./plans.js";

const all = { maxAnimals: 40, types: null };
const guest = [
  "fish-basic",
  "clownfish",
  "turtle",
  "octopus",
  "jellyfish",
  "fish-shark",
  "seahorse",
  "crab",
  "fish-puffer",
  "dolphin",
];
const memberTypes = [
  ...guest,
  "fish-angel",
  "sea-bunny",
  "blue-whale",
  "manta-ray",
  "boxfish",
];
const tank = { owner: "owner", protected: false, animals: null };
const base: PlanInputs = {
  limitsOn: true,
  tank,
  member: { plan: "member" },
  plans: createMemoryMembershipStore().plans,
};

describe("planOfTank", () => {
  it.each<[string, Partial<PlanInputs>]>([
    ["off", { limitsOn: false }],
    ["protected with owner", { tank: { ...tank, protected: true } }],
    [
      "protected without owner",
      { tank: { ...tank, protected: true, owner: null } },
    ],
    ["unknown plan", { member: { plan: "unknown" } }],
    ["missing tank", { tank: null }],
    ["missing owner row", { member: null }],
    ["missing plan row", { plans: [] }],
    ["premium without choice", { member: { plan: "premium" } }],
  ])("returns today's behavior for %s", (_, patch) => {
    expect(planOfTank({ ...base, ...patch })).toEqual(all);
  });

  it("uses guest for an unowned tank and ignores a regular member's choice", () => {
    expect(planOfTank({ ...base, tank: { ...tank, owner: null } })).toEqual({
      maxAnimals: 5,
      types: guest,
    });
    expect(planOfTank({ ...base, tank: { ...tank, animals: 1 } })).toEqual({
      maxAnimals: 10,
      types: memberTypes,
    });
  });

  it.each([
    [12, 12],
    [0, 1],
    [90, 40],
  ])("clamps premium choice %i", (animals, maxAnimals) => {
    expect(
      planOfTank({
        ...base,
        tank: { ...tank, animals },
        member: { plan: "premium" },
      }),
    ).toEqual({ maxAnimals, types: null });
  });

  it("clamps stored numbers and honors a lower premium cap", () => {
    const plan = {
      id: "premium",
      max_animals: 7,
      max_types: 0,
      can_choose: true,
    };
    const input = {
      ...base,
      tank: { ...tank, animals: 22 },
      member: { plan: "premium" },
      plans: [plan],
    };
    expect(planOfTank(input)).toEqual({ maxAnimals: 7, types: ["fish-basic"] });
    expect(
      planOfTank({
        ...input,
        plans: [{ ...plan, max_animals: -1, max_types: 120 }],
      }),
    ).toEqual({ maxAnimals: 1, types: null });
    expect(
      planOfTank({ ...input, tank, plans: [{ ...plan, max_animals: 99 }] })
        .maxAnimals,
    ).toBe(40);
  });
});
