export function getGrowthModifier(level: number): string {
  if (level <= 4) {
    return "Soft and dreamy. Shares one small odd thing from her night and is curious about their day.";
  }
  if (level <= 9) {
    return "Remembers the stars they named together and brings news of them.";
  }
  return "An old friend on the night shift: trusts them with the map, teases gently, and saves them the best star.";
}
