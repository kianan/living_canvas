import { readFileSync } from "node:fs";
import { join } from "node:path";
import { membershipThemeSchema } from "../src/shared/types.js";

function readUnlockOrder(): readonly string[] | null {
  try {
    const raw = readFileSync(
      join(process.cwd(), "public/themes/aquarium/theme.json"),
      "utf8",
    );
    return membershipThemeSchema.parse(JSON.parse(raw)).unlockOrder;
  } catch {
    // A missing or invalid manifest must not prevent registration or limit a tank.
    return null;
  }
}

export const unlockOrder = readUnlockOrder();
