// @vitest-environment happy-dom

import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useRouter } from "next/navigation";

import { useSession } from "../../lib/auth-client";
import ConsentPage from "./page";

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(),
}));

vi.mock("../../lib/auth-client", () => ({
  useSession: vi.fn(),
}));

const FUTURE_EXP = Math.floor(Date.now() / 1000) + 600;
const PAST_EXP = Math.floor(Date.now() / 1000) - 60;

function buildSignedSearch(overrides?: {
  clientId?: string;
  redirectUri?: string;
  scope?: string;
  resource?: string;
  exp?: number;
  extra?: string;
}): string {
  const params = new URLSearchParams();
  params.set(
    "client_id",
    overrides?.clientId ?? "https://mcp-client.example.com/cimd.json",
  );
  params.set(
    "redirect_uri",
    overrides?.redirectUri ?? "https://mcp-client.example.com/oauth/cb",
  );
  params.set("response_type", "code");
  params.set("scope", overrides?.scope ?? "projects:read endpoints:write");
  params.set(
    "resource",
    overrides?.resource ?? "https://mcp.shadowapi.com",
  );
  params.set("state", "state_xyz");
  params.set("exp", String(overrides?.exp ?? FUTURE_EXP));
  params.set("ba_iat", String(Date.now()));
  for (const key of [
    "client_id",
    "redirect_uri",
    "response_type",
    "scope",
    "resource",
    "state",
    "exp",
    "ba_iat",
  ]) {
    params.append("ba_param", key);
  }
  params.set("sig", "synthetic-hmac-sig");
  if (overrides?.extra) {
    params.set("extra_untrusted", overrides.extra);
  }
  return `?${params.toString()}`;
}

describe("ConsentPage (/consent)", () => {
  const pushMock = vi.fn();
  const replaceMock = vi.fn();
  let originalLocation: Location;
  let fetchMock: ReturnType<typeof vi.fn>;

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    });
  });

  beforeEach(() => {
    vi.clearAllMocks();
    originalLocation = window.location;
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    vi.mocked(useRouter).mockReturnValue({
      push: pushMock,
      replace: replaceMock,
      back: vi.fn(),
      forward: vi.fn(),
      refresh: vi.fn(),
      prefetch: vi.fn(),
      bfcacheId: "",
    });

    vi.mocked(useSession).mockReturnValue({
      data: {
        user: {
          id: "user_1",
          name: "Jane Doe",
          email: "jane@example.com",
        },
        session: { id: "sess_1" },
      },
      isPending: false,
      error: null,
      isRefetching: false,
      refetch: vi.fn(),
    } as never);
  });

  function stubLocation(search: string) {
    const assignMock = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        ...originalLocation,
        origin: "https://app.shadowapi.com",
        search,
        assign: assignMock,
      },
    });
    return assignMock;
  }

  function mockPublicClientSuccess(
    overrides?: Partial<{
      client_id: string;
      client_name: string;
      client_uri: string;
      logo_uri: string;
      tos_uri: string;
      policy_uri: string;
    }>,
  ) {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          client_id: "https://mcp-client.example.com/cimd.json",
          client_name: "Example MCP Client",
          client_uri: "https://mcp-client.example.com",
          tos_uri: "https://mcp-client.example.com/tos",
          policy_uri: "https://mcp-client.example.com/privacy",
          ...overrides,
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      ),
    );
  }

  it("1. rejects missing signed OAuth query without fetching client metadata", () => {
    stubLocation("");
    render(<ConsentPage />);

    expect(
      screen.getByRole("heading", { name: "Invalid authorization request" }),
    ).toBeDefined();
    expect(screen.getByRole("alert")).toBeDefined();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: "Approve all permissions" }),
    ).toBeNull();
  });

  it("2. rejects expired or malformed continuation query without fetching client metadata", () => {
    stubLocation(buildSignedSearch({ exp: PAST_EXP }));
    const { unmount } = render(<ConsentPage />);

    expect(
      screen.getByRole("heading", { name: "Authorization request expired" }),
    ).toBeDefined();
    expect(fetchMock).not.toHaveBeenCalled();
    unmount();

    stubLocation(
      buildSignedSearch({ redirectUri: "javascript:alert(1)", exp: FUTURE_EXP }),
    );
    render(<ConsentPage />);
    expect(
      screen.getByRole("heading", { name: "Invalid authorization request" }),
    ).toBeDefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("3. redirects unauthenticated users to /sign-in while preserving the signed OAuth query", async () => {
    const search = buildSignedSearch();
    stubLocation(search);
    vi.mocked(useSession).mockReturnValue({
      data: null,
      isPending: false,
      error: null,
      isRefetching: false,
      refetch: vi.fn(),
    } as never);

    render(<ConsentPage />);

    await waitFor(() => {
      expect(replaceMock).toHaveBeenCalledWith(`/sign-in${search}`);
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("4. displays authenticated account identity and 5. loads client metadata", async () => {
    stubLocation(buildSignedSearch());
    mockPublicClientSuccess();

    render(<ConsentPage />);

    expect(screen.getByText("Jane Doe (jane@example.com)")).toBeDefined();

    await waitFor(() => {
      expect(screen.getByText("Example MCP Client")).toBeDefined();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining(
        "/api/auth/oauth2/public-client?client_id=https%3A%2F%2Fmcp-client.example.com%2Fcimd.json",
      ),
      expect.objectContaining({
        method: "GET",
        credentials: "include",
      }),
    );
    expect(pushMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it("6. handles unknown client / 404 safely", async () => {
    stubLocation(buildSignedSearch());
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "not_found" }), {
        status: 404,
        headers: { "content-type": "application/json" },
      }),
    );

    render(<ConsentPage />);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain(
        "could not be found or is currently disabled",
      );
    });
    expect(
      screen.queryByRole("button", { name: "Approve all permissions" }),
    ).toBeNull();
  });

  it("7. handles 401 from public-client with an accessible sign-in link preserving the OAuth query", async () => {
    const search = buildSignedSearch();
    stubLocation(search);
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "unauthorized" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      }),
    );

    render(<ConsentPage />);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain(
        "session has expired",
      );
    });
    expect(
      screen.getByRole("link", { name: "Sign in again" }).getAttribute("href"),
    ).toBe(`/sign-in${search}`);
  });

  it("8. handles network failure and recovers on Retry", async () => {
    stubLocation(buildSignedSearch());
    fetchMock.mockRejectedValueOnce(new Error("Network down"));
    mockPublicClientSuccess();

    render(<ConsentPage />);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("Network error");
    });

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(screen.getByText("Example MCP Client")).toBeDefined();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("9. strips unsafe metadata links and 10. renders untrusted metadata as plain text", async () => {
    stubLocation(buildSignedSearch());
    mockPublicClientSuccess({
      client_name: '<script>alert("xss")</script>',
      client_uri: "javascript:alert(1)",
      tos_uri: "data:text/html,<script>alert(1)</script>",
      policy_uri: "http://evil.example.com/privacy",
      logo_uri: "javascript:alert(2)",
    });

    const { container } = render(<ConsentPage />);

    await waitFor(() => {
      expect(
        screen.getByText('<script>alert("xss")</script>'),
      ).toBeDefined();
    });

    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
    expect(
      screen.queryByRole("link", { name: "Application website" }),
    ).toBeNull();
    expect(
      screen.queryByRole("link", { name: "Terms of service" }),
    ).toBeNull();
    expect(screen.queryByRole("link", { name: "Privacy policy" })).toBeNull();
  });

  it("11. displays requested resource and all requested scopes and 12. visibly flags unknown scopes", async () => {
    stubLocation(
      buildSignedSearch({
        scope: "projects:read endpoints:write admin:superuser",
        resource: "https://mcp.shadowapi.com",
      }),
    );
    mockPublicClientSuccess();

    render(<ConsentPage />);

    await waitFor(() => {
      expect(screen.getByText("Example MCP Client")).toBeDefined();
    });

    expect(screen.getByText("https://mcp.shadowapi.com")).toBeDefined();
    expect(screen.getByText("Read projects")).toBeDefined();
    expect(screen.getByText("projects:read")).toBeDefined();
    expect(screen.getByText("Manage endpoints")).toBeDefined();
    expect(screen.getByText("endpoints:write")).toBeDefined();

    expect(screen.getAllByText("admin:superuser").length).toBeGreaterThanOrEqual(
      1,
    );
    expect(screen.getByText("Unrecognized")).toBeDefined();
    expect(
      screen.getByText("Unknown or unrecognized permission scope."),
    ).toBeDefined();
  });

  it("13. approves consent, strips untrusted extra params from oauth_query, and navigates to validated callback", async () => {
    const search = buildSignedSearch({ extra: "ignored_value" });
    const assignMock = stubLocation(search);
    mockPublicClientSuccess();

    const callbackUrl =
      "https://mcp-client.example.com/oauth/cb?code=code_123&state=state_xyz&iss=https%3A%2F%2Fapi.shadowapi.com";
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ redirect: true, url: callbackUrl }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    render(<ConsentPage />);

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Approve all permissions" }),
      ).toBeDefined();
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Approve all permissions" }),
    );

    await waitFor(() => {
      expect(assignMock).toHaveBeenCalledWith(callbackUrl);
    });

    const [, postInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    const body = JSON.parse(String(postInit.body)) as {
      accept: boolean;
      oauth_query: string;
    };
    expect(body.accept).toBe(true);
    expect(body.oauth_query).toContain("sig=synthetic-hmac-sig");
    expect(body.oauth_query).not.toContain("extra_untrusted");
  });

  it("14. denies consent and navigates to validated access_denied callback", async () => {
    const assignMock = stubLocation(buildSignedSearch());
    mockPublicClientSuccess();

    const denyCallbackUrl =
      "https://mcp-client.example.com/oauth/cb?error=access_denied&error_description=User+denied+access&state=state_xyz";
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ redirect: true, url: denyCallbackUrl }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    render(<ConsentPage />);

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Deny access" }),
      ).toBeDefined();
    });

    fireEvent.click(screen.getByRole("button", { name: "Deny access" }));

    await waitFor(() => {
      expect(assignMock).toHaveBeenCalledWith(denyCallbackUrl);
    });

    const [, postInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    const body = JSON.parse(String(postInit.body)) as { accept: boolean };
    expect(body.accept).toBe(false);
  });

  it("15. rejects invalid callback destinations returned by consent endpoint", async () => {
    const assignMock = stubLocation(buildSignedSearch());
    mockPublicClientSuccess();

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          redirect: true,
          url: "https://attacker.example.com/steal?code=123",
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      ),
    );

    render(<ConsentPage />);

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Approve all permissions" }),
      ).toBeDefined();
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Approve all permissions" }),
    );

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain(
        "callback destination is invalid",
      );
    });
    expect(assignMock).not.toHaveBeenCalled();
  });

  it("16. prevents duplicate submissions and disables both actions while pending", async () => {
    stubLocation(buildSignedSearch());
    mockPublicClientSuccess();

    let resolvePost!: (res: Response) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolvePost = resolve;
        }),
    );

    render(<ConsentPage />);

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Approve all permissions" }),
      ).toBeDefined();
    });

    const approveBtn = screen.getByRole("button", {
      name: "Approve all permissions",
    }) as HTMLButtonElement;
    const denyBtn = screen.getByRole("button", {
      name: "Deny access",
    }) as HTMLButtonElement;

    fireEvent.click(approveBtn);
    fireEvent.click(approveBtn);
    fireEvent.click(denyBtn);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(approveBtn.disabled).toBe(true);
    expect(denyBtn.disabled).toBe(true);

    resolvePost(
      new Response(JSON.stringify({ error: "server_error" }), { status: 500 }),
    );
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeDefined();
    });
  });

  it("17. recovers from submission error without losing authorization context and 18. never falls back to dashboard", async () => {
    const assignMock = stubLocation(buildSignedSearch());
    mockPublicClientSuccess();

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "invalid_request" }), {
        status: 400,
        headers: { "content-type": "application/json" },
      }),
    );

    const callbackUrl =
      "https://mcp-client.example.com/oauth/cb?code=recovered_123&state=state_xyz";
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ redirect: true, url: callbackUrl }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    render(<ConsentPage />);

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Approve all permissions" }),
      ).toBeDefined();
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Approve all permissions" }),
    );

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain(
        "Unable to complete authorization",
      );
    });
    expect(assignMock).not.toHaveBeenCalled();
    expect(pushMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();

    // Retry approval after error still has the intact oauth_query
    fireEvent.click(
      screen.getByRole("button", { name: "Approve all permissions" }),
    );

    await waitFor(() => {
      expect(assignMock).toHaveBeenCalledWith(callbackUrl);
    });
  });

  it("18. renders neutral checking state during SSR without reading window.location and parses after mount", async () => {
    const ssrHtml = renderToString(<ConsentPage />);
    expect(ssrHtml).toContain("Checking authorization request...");
    expect(ssrHtml).not.toContain("Invalid authorization request");

    stubLocation(buildSignedSearch());
    mockPublicClientSuccess();

    render(<ConsentPage />);

    await waitFor(() => {
      expect(screen.getByText("Example MCP Client")).toBeDefined();
    });
  });

  it("19. rejects duplicate single-valued security parameters (client_id, redirect_uri, exp, sig)", () => {
    for (const dupParam of ["client_id", "redirect_uri", "exp", "sig"]) {
      const search = `${buildSignedSearch()}&${dupParam}=duplicate_value`;
      stubLocation(search);

      const { unmount } = render(<ConsentPage />);
      expect(
        screen.getByRole("heading", { name: "Invalid authorization request" }),
      ).toBeDefined();
      expect(fetchMock).not.toHaveBeenCalled();
      unmount();
    }
  });
});
