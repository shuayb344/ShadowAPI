import { requestVoid } from "./client";
import type { RequestOptions } from "./types";

export function deleteAccount(options?: RequestOptions): Promise<void> {
  return requestVoid("/api/account", {
    ...options,
    method: "DELETE",
  });
}
