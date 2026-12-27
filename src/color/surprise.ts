export function pickSurprise(
  ids: readonly string[],
  currentId: string,
  random = Math.random,
): string | null {
  if (ids.length <= 1) return null;
  const choices = ids.filter((id) => id !== currentId);
  return choices[Math.floor(random() * choices.length)] ?? null;
}
