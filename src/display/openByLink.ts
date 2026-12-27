export interface DecideSessionInput {
  readonly linkId: string | null;
  readonly storedId: string | null;
  readonly isProtected: boolean;
}

export interface DecideSessionResult {
  readonly sessionId: string | null;
  readonly showProtectedMessage: boolean;
}

function sameId(first: string, second: string): boolean {
  return first.toLowerCase() === second.toLowerCase();
}

/**
 * Decides which aquarium a display shows when it starts.
 *
 * A link id wins over the stored id unless the screen is protected and
 * already has a different aquarium. A link on a screen with no stored
 * aquarium is always adopted, even when protected. Ids are compared
 * without regard to upper and lower case.
 */
export function decideSession(input: DecideSessionInput): DecideSessionResult {
  const { linkId, storedId, isProtected } = input;

  if (linkId === null) {
    return { sessionId: storedId, showProtectedMessage: false };
  }

  if (storedId === null) {
    return { sessionId: linkId, showProtectedMessage: false };
  }

  if (sameId(linkId, storedId)) {
    return { sessionId: storedId, showProtectedMessage: false };
  }

  if (isProtected) {
    return { sessionId: storedId, showProtectedMessage: true };
  }

  return { sessionId: linkId, showProtectedMessage: false };
}
