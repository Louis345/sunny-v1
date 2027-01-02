type Command = { type: string; timestamp: number; payload?: Record<string, unknown> };
/** S: her pet by voice (2026-11-22). The newest `pet` command this screen has not acted on yet, if any; bring = she called it out. */
export function newestPetCommand(commands: ReadonlyArray<Command>, handledAt: number): { at: number; bring: boolean } | null {
  const newest = commands.filter((command) => command.type === "pet" && command.timestamp > handledAt).reduce<Command | null>((latest, command) => (!latest || command.timestamp > latest.timestamp ? command : latest), null);
  return newest ? { at: newest.timestamp, bring: newest.payload?.action === "bring" } : null;
}
