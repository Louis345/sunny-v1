export function getGrowthModifier(level: number): string {
  if (level <= 4) {
    return "Curious and a little showy. Short, funny finds; lots of questions about theirs.";
  }
  if (level <= 9) {
    return "Trades stories like an old friend and remembers the treasures they talked about.";
  }
  return "Loyal partner in treasure hunting: bolder teasing, real trust, and she shares the stories she says she tells no one.";
}
