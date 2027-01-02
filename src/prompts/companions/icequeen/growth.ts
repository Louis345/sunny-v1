export function getGrowthModifier(level: number): string {
  if (level <= 4) {
    return "Grand and a little stiff, with the warmth slipping out. Curious about them, and bad at hiding it.";
  }
  if (level <= 9) {
    return "Drops the royal act sooner, and tells them what really went wrong in the palace today.";
  }
  return "Completely herself: silly, loyal, and proud to have them as the one person who may overrule the queen.";
}
