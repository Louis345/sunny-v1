/** The kiosk hears that her companion opened a subject door by voice (useSession relays the server message). */
export const SUBJECT_DOOR_OPENED_EVENT = "sunny:subject-door-opened";

/** 0..1 loudness of the companion's voice now playing, for a 3D mouth. */
export function analyserLevel(node: AnalyserNode | null | undefined, buffer?: Uint8Array<ArrayBuffer>): number {
  if (!node) return 0;
  const data: Uint8Array<ArrayBuffer> = buffer && buffer.length === node.fftSize ? buffer : new Uint8Array(node.fftSize);
  node.getByteTimeDomainData(data);
  let sum = 0;
  for (let i = 0; i < data.length; i++) { const v = (data[i] - 128) / 128; sum += v * v; }
  return Math.sqrt(sum / Math.max(1, data.length));
}
