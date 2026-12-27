import { describe, expect, it } from "vitest";
import { decideSession } from "./openByLink";

const ID_A = "11111111-1111-4111-8111-111111111111";
const ID_B = "22222222-2222-4222-8222-222222222222";

describe("decideSession", () => {
  it("uses the stored id when there is no link id", () => {
    expect(
      decideSession({ linkId: null, storedId: ID_B, isProtected: false }),
    ).toEqual({ sessionId: ID_B, showProtectedMessage: false });
  });

  it("uses the stored id when there is no link id and the screen is protected", () => {
    expect(
      decideSession({ linkId: null, storedId: ID_B, isProtected: true }),
    ).toEqual({ sessionId: ID_B, showProtectedMessage: false });
  });

  it("returns no id when there is neither a link id nor a stored id", () => {
    expect(
      decideSession({ linkId: null, storedId: null, isProtected: false }),
    ).toEqual({ sessionId: null, showProtectedMessage: false });
    expect(
      decideSession({ linkId: null, storedId: null, isProtected: true }),
    ).toEqual({ sessionId: null, showProtectedMessage: false });
  });

  it("keeps the stored id when the link id is the same", () => {
    expect(
      decideSession({ linkId: ID_A, storedId: ID_A, isProtected: false }),
    ).toEqual({ sessionId: ID_A, showProtectedMessage: false });
  });

  it("keeps the stored id when the link id is the same in capital letters", () => {
    expect(
      decideSession({
        linkId: ID_A.toUpperCase(),
        storedId: ID_A,
        isProtected: false,
      }),
    ).toEqual({ sessionId: ID_A, showProtectedMessage: false });
    expect(
      decideSession({
        linkId: ID_A,
        storedId: ID_A.toUpperCase(),
        isProtected: true,
      }),
    ).toEqual({ sessionId: ID_A.toUpperCase(), showProtectedMessage: false });
  });

  it("uses the link id when it differs from the stored id and the screen is not protected", () => {
    expect(
      decideSession({ linkId: ID_A, storedId: ID_B, isProtected: false }),
    ).toEqual({ sessionId: ID_A, showProtectedMessage: false });
  });

  it("keeps the stored id and shows the message when a different link id opens a protected screen", () => {
    expect(
      decideSession({ linkId: ID_A, storedId: ID_B, isProtected: true }),
    ).toEqual({ sessionId: ID_B, showProtectedMessage: true });
  });

  it("uses the link id when the screen has no stored id", () => {
    expect(
      decideSession({ linkId: ID_A, storedId: null, isProtected: false }),
    ).toEqual({ sessionId: ID_A, showProtectedMessage: false });
  });

  it("uses the link id when the screen has no stored id even when protected", () => {
    expect(
      decideSession({ linkId: ID_A, storedId: null, isProtected: true }),
    ).toEqual({ sessionId: ID_A, showProtectedMessage: false });
  });
});
