import { AsyncLocalStorage } from "node:async_hooks";

const requestIdStorage = new AsyncLocalStorage<string>();

/**
 * Returns the correlation ID for the active async request context, if any.
 */
export function getCurrentRequestId(): string | undefined {
  return requestIdStorage.getStore();
}

/**
 * Runs `fn` with `requestId` bound to the active `AsyncLocalStorage` store.
 */
export function runWithRequestId<T>(requestId: string, fn: () => T): T {
  return requestIdStorage.run(requestId, fn);
}
