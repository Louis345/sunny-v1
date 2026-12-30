import { createHash } from 'node:crypto';

/** Bounded traversal: JSON deeper than MAX_DEPTH is rejected, including cycles. */
/** Deep enough for a lesson with questions two deep (contract 82); a runaway value still stops here. */
const MAX_DEPTH = 20;

export function canonicalJson(value: unknown, depth = 0): string {
  if (depth > MAX_DEPTH) throw new Error('chart_json_depth');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + Array.from(value, item => canonicalJson(item, depth + 1)).join(',') + ']';
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonicalJson((value as Record<string, unknown>)[key], depth + 1)).join(',') + '}';
  }
  throw new Error('chart_json_invalid');
}

export function eventId(type: string, naturalKey: unknown): string {
  return createHash('sha256').update(canonicalJson({ type, naturalKey })).digest('hex');
}
