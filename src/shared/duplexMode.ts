/**
 * Full duplex, one step at a time (owner 12/18). off: the old walkie-talkie, the browser drops the mic while Elli's
 * voice plays. shadow (default): the mic stays open, and the server only logs what would have interrupted her and
 * whether it was her own echo. live: the child can really cut in. Set with SUNNY_DUPLEX on the server.
 */
export type DuplexMode = "off" | "shadow" | "live";

export function readDuplexMode(raw: string | undefined): DuplexMode {
  const value = (raw ?? "").trim().toLowerCase();
  return value === "off" || value === "live" ? value : "shadow";
}

/** Whether a mic frame goes to speech recognition. */
export function shouldSendMicFrame(input: { playing: boolean; mode: DuplexMode }): boolean {
  return !input.playing || input.mode !== "off";
}
