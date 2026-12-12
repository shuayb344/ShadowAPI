"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { api, isApiError, type ApiKey } from "../../lib/api";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";

export interface EndpointApiKeysSectionProps {
  projectId: string | null;
  endpointId: string | null;
}

interface ApiKeyListState {
  projectId: string | null;
  endpointId: string | null;
  items: ApiKey[];
  error: string | null;
  isLoading: boolean;
}

const INITIAL_API_KEY_LIST_STATE: ApiKeyListState = {
  projectId: null,
  endpointId: null,
  items: [],
  error: null,
  isLoading: false,
};

function describeKeyStatus(key: ApiKey): {
  label: "Active" | "Expired" | "Revoked";
  variant: "success" | "warning" | "outline";
} {
  if (key.revokedAt !== null) {
    return { label: "Revoked", variant: "outline" };
  }

  if (key.expiresAt !== null) {
    const expiry = Date.parse(key.expiresAt);
    if (!Number.isNaN(expiry) && expiry <= Date.now()) {
      return { label: "Expired", variant: "warning" };
    }
  }

  return { label: "Active", variant: "success" };
}

/**
 * Renders the read-only API keys section on the endpoint detail page.
 *
 * Loads key metadata for the active endpoint. Key creation, revocation, and
 * deletion are not part of this section yet.
 */
export function EndpointApiKeysSection({
  projectId,
  endpointId,
}: EndpointApiKeysSectionProps) {
  const [apiKeyState, setApiKeyState] = useState<ApiKeyListState>(
    INITIAL_API_KEY_LIST_STATE,
  );

  const isMountedRef = useRef(true);
  const activeTargetRef = useRef<{
    projectId: string | null;
    endpointId: string | null;
  }>({ projectId, endpointId });
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestGenerationRef = useRef(0);

  useLayoutEffect(() => {
    activeTargetRef.current = { projectId, endpointId };
  }, [projectId, endpointId]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadApiKeys = useCallback(
    async (targetProjectId: string, targetEndpointId: string) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const generation = ++requestGenerationRef.current;

      setApiKeyState({
        projectId: targetProjectId,
        endpointId: targetEndpointId,
        items: [],
        error: null,
        isLoading: true,
      });

      try {
        const keys = await api.apiKeys.list(
          targetProjectId,
          targetEndpointId,
          { signal: controller.signal },
        );

        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          requestGenerationRef.current !== generation ||
          activeTargetRef.current.projectId !== targetProjectId ||
          activeTargetRef.current.endpointId !== targetEndpointId
        ) {
          return;
        }

        setApiKeyState({
          projectId: targetProjectId,
          endpointId: targetEndpointId,
          items: keys,
          error: null,
          isLoading: false,
        });
      } catch (err) {
        if (
          !isMountedRef.current ||
          controller.signal.aborted ||
          requestGenerationRef.current !== generation ||
          activeTargetRef.current.projectId !== targetProjectId ||
          activeTargetRef.current.endpointId !== targetEndpointId ||
          (err instanceof Error && err.name === "AbortError")
        ) {
          return;
        }

        setApiKeyState({
          projectId: targetProjectId,
          endpointId: targetEndpointId,
          items: [],
          error: isApiError(err) ? err.message : "Failed to load API keys.",
          isLoading: false,
        });
      } finally {
        if (
          isMountedRef.current &&
          abortControllerRef.current === controller &&
          requestGenerationRef.current === generation
        ) {
          abortControllerRef.current = null;
          setApiKeyState((prev) =>
            prev.projectId === targetProjectId &&
            prev.endpointId === targetEndpointId &&
            prev.isLoading
              ? { ...prev, isLoading: false }
              : prev,
          );
        }
      }
    },
    [],
  );

  useEffect(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    requestGenerationRef.current += 1;

    if (!projectId || !endpointId) {
      setApiKeyState(INITIAL_API_KEY_LIST_STATE);
      return;
    }

    void loadApiKeys(projectId, endpointId);

    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      requestGenerationRef.current += 1;
    };
  }, [projectId, endpointId, loadApiKeys]);

  if (!projectId || !endpointId) {
    return null;
  }

  const hasCurrentTargetState =
    projectId !== null &&
    endpointId !== null &&
    apiKeyState.projectId === projectId &&
    apiKeyState.endpointId === endpointId;

  const visibleKeys = hasCurrentTargetState ? apiKeyState.items : [];
  const visibleError = hasCurrentTargetState ? apiKeyState.error : null;
  const showLoading =
    Boolean(projectId && endpointId) &&
    (!hasCurrentTargetState || apiKeyState.isLoading);

  return (
    <section
      aria-labelledby="endpoint-api-keys-heading"
      className="space-y-4 border border-border bg-surface p-4 sm:p-6 clip-angular"
    >
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[11px] uppercase tracking-wider text-primary">
            Access Control
          </p>
          <h2
            id="endpoint-api-keys-heading"
            className="mt-1 font-display text-lg font-semibold text-foreground"
          >
            API Keys
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Keys protect this endpoint. Callers send a key in{" "}
            <code className="text-foreground">x-api-key</code> or{" "}
            <code className="text-foreground">Authorization: Bearer</code>.
          </p>
        </div>

        <Button
          variant="primary"
          size="sm"
          className="h-10 w-full shrink-0 px-4 whitespace-nowrap sm:h-8 sm:w-auto sm:px-3"
          disabled
          title="API key creation is not available yet"
        >
          Create Key
        </Button>
      </div>

      {showLoading ? (
        <div
          role="status"
          className="py-6 text-sm font-medium text-muted-foreground"
        >
          Loading API keys...
        </div>
      ) : visibleError ? (
        <div className="space-y-4 border border-error/40 bg-error/10 p-4">
          <p role="alert" className="text-sm text-error">
            {visibleError}
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              if (projectId && endpointId) {
                void loadApiKeys(projectId, endpointId);
              }
            }}
          >
            Retry
          </Button>
        </div>
      ) : visibleKeys.length === 0 ? (
        <div className="border border-border bg-surface-elevated p-8 text-center">
          <h3 className="font-display text-base font-semibold text-foreground">
            No API keys yet
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
            This endpoint currently accepts public mock requests. API key
            creation is not available in this view yet.
          </p>
        </div>
      ) : (
        <ul aria-label="API keys" className="divide-y divide-border border border-border">
          {visibleKeys.map((key) => {
            const status = describeKeyStatus(key);
            return (
              <li
                key={key.id}
                className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <p className="break-words text-sm font-medium text-foreground">
                    {key.name}
                  </p>
                  <code className="inline-block max-w-full break-all border border-border bg-background px-2 py-0.5 font-mono text-xs text-muted-foreground">
                    {key.keyPrefix}
                  </code>
                </div>
                <Badge variant={status.variant} className="shrink-0">
                  {status.label}
                </Badge>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
