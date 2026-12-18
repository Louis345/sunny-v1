/**
 * Who a piece of work is for (contract 70): the session and child that every Claude call, voice use and chart row of
 * that work belongs to. Carried by AsyncLocalStorage so no caller has to pass it. The store is one mutable object per
 * kiosk connection: the session fills it in when it starts, and every later await of that connection sees it.
 */
import { AsyncLocalStorage } from "node:async_hooks";

/** nodeId and boardId name the stop and board a game build is for (FREE-01), so its cost reconciles per board. */
export type UsageContext = { sessionId?: string; childId?: string; userAgent?: string; nodeId?: string; boardId?: string };
const storage = new AsyncLocalStorage<UsageContext>();

export function runWithUsageContext<T>(context: UsageContext, work: () => T): T {
  return storage.run(context, work);
}
export function currentUsageContext(): UsageContext | undefined {
  return storage.getStore();
}

const CHILD_ID = /^[a-z][a-z0-9_-]{0,63}$/;
type RequestLike = { body?: unknown; query?: Record<string, unknown>; path?: string };
/** The child an HTTP request names (body or query `childId`, or `/api/learning/<child>/…`), if any. */
export function childIdOfRequest(req: RequestLike): string | undefined {
  const fromBody = req.body && typeof req.body === "object" ? (req.body as { childId?: unknown }).childId : undefined;
  const raw = fromBody ?? req.query?.childId ?? req.path?.match(/^\/api\/learning\/([^/]+)/)?.[1];
  const id = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return CHILD_ID.test(id) ? id : undefined;
}
/** Express middleware: work done for a request that names a child is attributed to that child (and her open session). */
export function usageContextMiddleware(req: RequestLike, _res: unknown, next: () => void): void {
  const childId = childIdOfRequest(req);
  if (!childId) { next(); return; }
  runWithUsageContext({ childId }, next);
}
