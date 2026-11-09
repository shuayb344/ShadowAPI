import { describe, expect, it } from "vitest";

import {
  authClient,
  getSession,
  signIn,
  signOut,
  signUp,
  useSession,
} from "./auth-client";

describe("authClient", () => {
  it("initializes the client module successfully", () => {
    expect(authClient).toBeDefined();
    expect(typeof authClient).toBe("function");
  });

  it("exposes the expected authentication methods on authClient", () => {
    expect(typeof authClient.signIn).toBe("function");
    expect(typeof authClient.signIn.email).toBe("function");
    expect(typeof authClient.signUp).toBe("function");
    expect(typeof authClient.signUp.email).toBe("function");
    expect(typeof authClient.signOut).toBe("function");
    expect(typeof authClient.getSession).toBe("function");
    expect(typeof authClient.useSession).toBe("function");
  });

  it("exposes destructured helper methods matching authClient capabilities", () => {
    expect(typeof signIn).toBe("function");
    expect(typeof signIn.email).toBe("function");
    expect(typeof signUp).toBe("function");
    expect(typeof signUp.email).toBe("function");
    expect(typeof signOut).toBe("function");
    expect(typeof getSession).toBe("function");
    expect(typeof useSession).toBe("function");
  });
});
