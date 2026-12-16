"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { BrandMark } from "../../components/BrandMark";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { useSession } from "../../lib/auth-client";
import {
  getConsentCallbackRedirectUrl,
  getOAuthScopeDisplay,
  sanitizeClientMetadataUrl,
} from "../../lib/oauth-consent";
import {
  buildAuthSwitchHref,
  hasSignedOAuthQuery,
} from "../../lib/oauth-continuation";

interface ParsedConsentRequest {
  clientId: string;
  redirectUri: string;
  scopes: string[];
  resources: string[];
  oauthQuery: string;
}

interface PublicClientMetadata {
  client_id: string;
  client_name?: string;
  client_uri?: string;
  logo_uri?: string;
  tos_uri?: string;
  policy_uri?: string;
  contacts?: string[];
}

type ConsentRequestState =
  | { status: "checking" }
  | { status: "valid"; value: ParsedConsentRequest }
  | { status: "invalid"; reason: "missing" | "expired" | "invalid" };

type ClientLoadState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "loaded"; client: PublicClientMetadata }
  | { status: "unauthorized" }
  | { status: "not_found" }
  | { status: "error"; message: string };

function parseConsentSearch(search: string): ConsentRequestState {
  if (!hasSignedOAuthQuery(search)) {
    return { status: "invalid", reason: "missing" };
  }

  const params = new URLSearchParams(search);
  if (
    params.getAll("client_id").length !== 1 ||
    params.getAll("redirect_uri").length !== 1 ||
    params.getAll("exp").length !== 1 ||
    params.getAll("sig").length !== 1
  ) {
    return { status: "invalid", reason: "invalid" };
  }

  const clientId = params.get("client_id")?.trim() ?? "";
  const redirectUri = params.get("redirect_uri") ?? "";
  const rawExp = params.get("exp");
  const expSeconds = rawExp === null ? Number.NaN : Number(rawExp);

  if (!clientId || !redirectUri) {
    return { status: "invalid", reason: "invalid" };
  }

  if (
    getConsentCallbackRedirectUrl(
      { redirect: true, url: redirectUri },
      redirectUri,
    ) === null
  ) {
    return { status: "invalid", reason: "invalid" };
  }

  if (!Number.isFinite(expSeconds) || expSeconds <= 0) {
    return { status: "invalid", reason: "invalid" };
  }

  if (expSeconds * 1000 <= Date.now()) {
    return { status: "invalid", reason: "expired" };
  }

  const signedParamNames = new Set(params.getAll("ba_param"));
  let hasExtraParam = false;
  const filteredParams = new URLSearchParams();
  for (const [key, value] of params.entries()) {
    if (key === "sig" || key === "ba_param" || signedParamNames.has(key)) {
      filteredParams.append(key, value);
    } else {
      hasExtraParam = true;
    }
  }

  const oauthQuery = hasExtraParam
    ? filteredParams.toString()
    : search.startsWith("?")
      ? search.slice(1)
      : search;

  const scopes = (params.get("scope") ?? "")
    .split(/\s+/)
    .map((scope) => scope.trim())
    .filter(Boolean);
  const resources = params
    .getAll("resource")
    .map((resource) => resource.trim())
    .filter(Boolean);

  return {
    status: "valid",
    value: {
      clientId,
      redirectUri,
      scopes,
      resources,
      oauthQuery,
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asOptionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0
    ? value
    : undefined;
}

function asOptionalStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const items = value.filter(
    (item): item is string => typeof item === "string" && item.trim().length > 0,
  );
  return items.length > 0 ? items : undefined;
}

function parsePublicClientResponse(
  payload: unknown,
): PublicClientMetadata | null {
  if (!isRecord(payload)) {
    return null;
  }
  const clientId = asOptionalString(payload.client_id);
  if (!clientId) {
    return null;
  }

  return {
    client_id: clientId,
    client_name: asOptionalString(payload.client_name),
    client_uri: asOptionalString(payload.client_uri),
    logo_uri: asOptionalString(payload.logo_uri),
    tos_uri: asOptionalString(payload.tos_uri),
    policy_uri: asOptionalString(payload.policy_uri),
    contacts: asOptionalStringArray(payload.contacts),
  };
}

export default function ConsentPage() {
  const router = useRouter();
  const { data: session, isPending: isSessionPending } = useSession();

  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);
  const clientRequestIdRef = useRef(0);
  const submitRequestIdRef = useRef(0);
  const hasRedirectedToSignInRef = useRef(false);

  const [rawSearch, setRawSearch] = useState("");
  const [requestState, setRequestState] = useState<ConsentRequestState>({
    status: "checking",
  });
  const [clientState, setClientState] = useState<ClientLoadState>({
    status: "idle",
  });
  const [retryCount, setRetryCount] = useState(0);
  const [submittingAction, setSubmittingAction] = useState<
    "approve" | "deny" | null
  >(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    const search = window.location.search;
    setRawSearch(search);
    setRequestState(parseConsentSearch(search));
    return () => {
      isMountedRef.current = false;
      clientRequestIdRef.current += 1;
      submitRequestIdRef.current += 1;
      isSubmittingRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (
      requestState.status === "valid" &&
      !isSessionPending &&
      !session?.user &&
      !hasRedirectedToSignInRef.current
    ) {
      hasRedirectedToSignInRef.current = true;
      router.replace(buildAuthSwitchHref("/sign-in", rawSearch));
    }
  }, [requestState.status, isSessionPending, session, router, rawSearch]);

  useEffect(() => {
    if (requestState.status !== "valid" || isSessionPending || !session?.user) {
      return;
    }

    const controller = new AbortController();
    const requestId = ++clientRequestIdRef.current;
    setClientState({ status: "loading" });

    const query = new URLSearchParams({
      client_id: requestState.value.clientId,
    });

    fetch(`/api/auth/oauth2/public-client?${query.toString()}`, {
      method: "GET",
      credentials: "include",
      signal: controller.signal,
      headers: {
        accept: "application/json",
      },
    })
      .then(async (response) => {
        if (!isMountedRef.current || clientRequestIdRef.current !== requestId) {
          return;
        }

        if (response.status === 401) {
          setClientState({ status: "unauthorized" });
          return;
        }

        if (response.status === 404) {
          setClientState({ status: "not_found" });
          return;
        }

        if (!response.ok) {
          setClientState({
            status: "error",
            message:
              "Unable to load application details. Please try again.",
          });
          return;
        }

        let payload: unknown;
        try {
          payload = await response.json();
        } catch {
          if (!isMountedRef.current || clientRequestIdRef.current !== requestId) {
            return;
          }
          setClientState({
            status: "error",
            message:
              "Received an invalid response while loading application details.",
          });
          return;
        }

        if (!isMountedRef.current || clientRequestIdRef.current !== requestId) {
          return;
        }

        const parsedClient = parsePublicClientResponse(payload);
        if (!parsedClient) {
          setClientState({
            status: "error",
            message:
              "Received incomplete application metadata. Please try again.",
          });
          return;
        }

        setClientState({ status: "loaded", client: parsedClient });
      })
      .catch((error: unknown) => {
        if (
          controller.signal.aborted ||
          (error instanceof DOMException && error.name === "AbortError")
        ) {
          return;
        }
        if (!isMountedRef.current || clientRequestIdRef.current !== requestId) {
          return;
        }
        setClientState({
          status: "error",
          message:
            "Network error while loading application details. Please check your connection and try again.",
        });
      });

    return () => {
      controller.abort();
    };
  }, [requestState, isSessionPending, session, retryCount]);

  const handleRetryClientLoad = useCallback(() => {
    setRetryCount((count) => count + 1);
  }, []);

  async function handleDecision(accept: boolean) {
    if (
      requestState.status !== "valid" ||
      clientState.status !== "loaded" ||
      isSubmittingRef.current ||
      submittingAction !== null
    ) {
      return;
    }

    const requestId = ++submitRequestIdRef.current;
    isSubmittingRef.current = true;
    setSubmittingAction(accept ? "approve" : "deny");
    setSubmitError(null);

    try {
      const response = await fetch("/api/auth/oauth2/consent", {
        method: "POST",
        credentials: "include",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          accept,
          oauth_query: requestState.value.oauthQuery,
        }),
      });

      if (!isMountedRef.current || submitRequestIdRef.current !== requestId) {
        return;
      }

      if (response.status === 401) {
        setSubmitError(
          "Your session has expired. Please sign in again to continue.",
        );
        return;
      }

      if (!response.ok) {
        setSubmitError(
          "Unable to complete authorization. Please try again or restart from the application.",
        );
        return;
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        if (!isMountedRef.current || submitRequestIdRef.current !== requestId) {
          return;
        }
        setSubmitError(
          "Received an invalid response from the authorization server.",
        );
        return;
      }

      const callbackUrl = getConsentCallbackRedirectUrl(
        payload,
        requestState.value.redirectUri,
      );
      if (!callbackUrl) {
        setSubmitError(
          "Authorization could not be completed because the callback destination is invalid.",
        );
        return;
      }

      window.location.assign(callbackUrl);
    } catch {
      if (!isMountedRef.current || submitRequestIdRef.current !== requestId) {
        return;
      }
      setSubmitError(
        "Network error. Please check your connection and try again.",
      );
    } finally {
      if (submitRequestIdRef.current === requestId) {
        isSubmittingRef.current = false;
        if (isMountedRef.current) {
          setSubmittingAction(null);
        }
      }
    }
  }

  if (requestState.status === "checking") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4 py-12 text-foreground sm:px-6 lg:px-8">
        <div className="w-full max-w-md border border-border bg-surface p-8 text-center clip-angular">
          <div className="flex justify-center">
            <BrandMark />
          </div>
          <p
            role="status"
            className="mt-4 text-sm font-medium text-muted-foreground"
          >
            Checking authorization request...
          </p>
        </div>
      </main>
    );
  }

  if (requestState.status === "invalid") {
    const title =
      requestState.reason === "expired"
        ? "Authorization request expired"
        : "Invalid authorization request";
    const description =
      requestState.reason === "expired"
        ? "This OAuth authorization request has expired. Return to the requesting application and start the sign-in flow again."
        : "This page requires a valid signed OAuth authorization request from ShadowAPI.";

    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4 py-12 text-foreground sm:px-6 lg:px-8">
        <div className="w-full max-w-md space-y-5 border border-border bg-surface p-8 text-center clip-angular">
          <div className="flex justify-center">
            <BrandMark />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-xl font-bold tracking-tight text-foreground">
              {title}
            </h1>
            <p role="alert" className="text-sm text-muted-foreground">
              {description}
            </p>
          </div>
          <div className="pt-2">
            <Link
              href="/dashboard"
              className="inline-flex h-10 items-center justify-center border border-border-strong bg-surface-elevated px-4 text-sm font-medium text-foreground transition-colors hover:bg-surface-hover"
            >
              Back to dashboard
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (isSessionPending || !session?.user) {
    const statusText = isSessionPending
      ? "Checking session..."
      : "Redirecting to sign in...";

    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4 py-12 text-foreground sm:px-6 lg:px-8">
        <div className="w-full max-w-md border border-border bg-surface p-8 text-center clip-angular">
          <div className="flex justify-center">
            <BrandMark />
          </div>
          <p
            role="status"
            className="mt-4 text-sm font-medium text-muted-foreground"
          >
            {statusText}
          </p>
        </div>
      </main>
    );
  }

  const signInHref = buildAuthSwitchHref("/sign-in", rawSearch);
  const { scopes, resources } = requestState.value;
  const scopeDisplays = scopes.map((scope) => getOAuthScopeDisplay(scope));

  const client =
    clientState.status === "loaded" ? clientState.client : undefined;
  const clientWebsiteUrl = client
    ? sanitizeClientMetadataUrl(client.client_uri)
    : null;
  const clientTosUrl = client ? sanitizeClientMetadataUrl(client.tos_uri) : null;
  const clientPolicyUrl = client
    ? sanitizeClientMetadataUrl(client.policy_uri)
    : null;
  const clientLogoUrl = client
    ? sanitizeClientMetadataUrl(client.logo_uri)
    : null;
  const hasMetadataLinks = Boolean(
    clientWebsiteUrl || clientTosUrl || clientPolicyUrl,
  );

  const isBusy = submittingAction !== null;

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-12 text-foreground sm:px-6 lg:px-8">
      <div className="w-full max-w-lg space-y-6 border border-border bg-surface p-8 clip-angular">
        <div className="space-y-3 text-center">
          <div className="flex justify-center">
            <BrandMark />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
              Authorize application
            </h1>
            <p className="text-sm text-muted-foreground">
              Review the requested permissions before granting access to your
              ShadowAPI account
            </p>
          </div>
        </div>

        <section
          aria-label="Authenticated account"
          className="border border-border bg-surface-elevated px-4 py-3"
        >
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Signed in as
          </p>
          <p className="mt-1 text-sm font-medium text-foreground">
            {session.user.name
              ? `${session.user.name} (${session.user.email})`
              : session.user.email}
          </p>
        </section>

        {clientState.status === "loading" || clientState.status === "idle" ? (
          <div
            role="status"
            className="border border-border bg-surface-elevated px-4 py-6 text-center text-sm text-muted-foreground"
          >
            Loading application details...
          </div>
        ) : clientState.status === "unauthorized" ? (
          <div
            role="alert"
            className="space-y-3 border border-error-border bg-error-bg px-4 py-4 text-sm text-error"
          >
            <p>Your session has expired. Please sign in again to continue.</p>
            <Link
              href={signInHref}
              className="inline-flex h-9 items-center justify-center border border-border-strong bg-surface-elevated px-4 text-sm font-medium text-foreground transition-colors hover:bg-surface-hover"
            >
              Sign in again
            </Link>
          </div>
        ) : clientState.status === "not_found" ? (
          <div
            role="alert"
            className="space-y-3 border border-error-border bg-error-bg px-4 py-4 text-sm text-error"
          >
            <p>
              The requesting application could not be found or is currently
              disabled.
            </p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleRetryClientLoad}
            >
              Retry
            </Button>
          </div>
        ) : clientState.status === "error" ? (
          <div
            role="alert"
            className="space-y-3 border border-error-border bg-error-bg px-4 py-4 text-sm text-error"
          >
            <p>{clientState.message}</p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleRetryClientLoad}
            >
              Retry
            </Button>
          </div>
        ) : (
          <div className="space-y-5">
            <section
              aria-label="Requesting application"
              className="space-y-2 border border-border bg-surface-elevated p-4"
            >
              <div className="flex items-center gap-3">
                {clientLogoUrl && (
                  <img
                    src={clientLogoUrl}
                    alt={`${client?.client_name ?? client?.client_id} logo`}
                    className="h-9 w-9 shrink-0 rounded border border-border object-contain"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    Requesting application
                  </p>
                  <p className="truncate text-base font-semibold text-foreground">
                    {client?.client_name ?? client?.client_id}
                  </p>
                  {client?.client_name && (
                    <p className="truncate font-mono text-xs text-muted-foreground">
                      {client.client_id}
                    </p>
                  )}
                </div>
              </div>

              {hasMetadataLinks && (
                <div className="flex flex-wrap gap-3 pt-1 text-xs">
                  {clientWebsiteUrl && (
                    <a
                      href={clientWebsiteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary underline underline-offset-4 hover:text-primary-hover"
                    >
                      Application website
                    </a>
                  )}
                  {clientTosUrl && (
                    <a
                      href={clientTosUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary underline underline-offset-4 hover:text-primary-hover"
                    >
                      Terms of service
                    </a>
                  )}
                  {clientPolicyUrl && (
                    <a
                      href={clientPolicyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary underline underline-offset-4 hover:text-primary-hover"
                    >
                      Privacy policy
                    </a>
                  )}
                </div>
              )}
            </section>

            {resources.length > 0 && (
              <section
                aria-label="Requested resources"
                className="space-y-2"
              >
                <h2 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Target resource
                </h2>
                <div className="flex flex-wrap gap-2">
                  {resources.map((resource) => (
                    <Badge key={resource} variant="info" className="font-mono">
                      {resource}
                    </Badge>
                  ))}
                </div>
              </section>
            )}

            <section aria-label="Requested permissions" className="space-y-2">
              <h2 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Requested permissions
              </h2>
              {scopeDisplays.length === 0 ? (
                <p className="border border-border bg-surface-elevated px-4 py-3 text-sm text-muted-foreground">
                  No specific scopes requested.
                </p>
              ) : (
                <ul className="divide-y divide-border border border-border bg-surface-elevated">
                  {scopeDisplays.map((item) => (
                    <li key={item.scope} className="space-y-1 px-4 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-medium text-foreground">
                          {item.label}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {!item.isApproved && (
                            <Badge variant="warning">Unrecognized</Badge>
                          )}
                          <Badge variant="outline" className="font-mono">
                            {item.scope}
                          </Badge>
                        </div>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {item.description}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {submitError && (
              <div
                role="alert"
                className="border border-error-border bg-error-bg px-3.5 py-2.5 text-sm text-error"
              >
                {submitError}
              </div>
            )}

            <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="secondary"
                size="lg"
                disabled={isBusy}
                loading={submittingAction === "deny"}
                loadingText="Denying..."
                onClick={() => void handleDecision(false)}
                className="sm:flex-1"
              >
                Deny access
              </Button>
              <Button
                type="button"
                variant="primary"
                size="lg"
                disabled={isBusy}
                loading={submittingAction === "approve"}
                loadingText="Approving..."
                onClick={() => void handleDecision(true)}
                className="sm:flex-1"
              >
                Approve all permissions
              </Button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
