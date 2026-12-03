/**
 * Who a piece of work is for (contract 70): the session and child that every Claude call, voice use and chart row of
 * that work belongs to. Carried by AsyncLocalStorage so no caller has to pass it. The store is one mutable object per
 * kiosk connection: the session fills it in when it starts, and every later await of that connection sees it.
 */
import { AsyncLocalStorage } from "node:async_hooks";

export type UsageContext = { sessionId?: string; childId?: string; userAgent?: string };
const storage = new AsyncLocalStorage<UsageContext>();

export function runWithUsageContext<T>(context: UsageContext, work: () => T): T {
  return storage.run(context, work);
}
export function currentUsageContext(): UsageContext | undefined {
  return storage.getStore();
}
