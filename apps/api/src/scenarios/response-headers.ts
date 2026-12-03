/**
 * HTTP headers that control message framing or hop-by-hop connection management.
 * User-configured mock scenarios must not set these headers.
 */
export const PROHIBITED_RESPONSE_HEADERS: ReadonlySet<string> = new Set([
  "content-length",
  "transfer-encoding",
  "connection",
  "keep-alive",
  "proxy-connection",
  "te",
  "trailer",
  "upgrade",
]);

/**
 * Returns `true` if `name` is a prohibited framing or hop-by-hop response header
 * (case-insensitive).
 */
export function isProhibitedResponseHeader(name: string): boolean {
  return PROHIBITED_RESPONSE_HEADERS.has(name.toLowerCase());
}
