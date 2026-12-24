export const DEFAULT_SENT_MESSAGE = "Your fish is swimming! 🐟";

/**
 * The sentence shown after a drawing was sent: the one for the template that
 * was sent, or the default when the theme has none for it.
 */
export function resolveSentMessage(
  templateId: string,
  sentMessages?: Readonly<Record<string, string>>,
): string {
  const custom = sentMessages?.[templateId];
  return custom !== undefined && custom.length > 0
    ? custom
    : DEFAULT_SENT_MESSAGE;
}
