"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import {
  api,
  isApiError,
  type ApiKey,
  type CreatedApiKey,
} from "../../lib/api";
import { Badge, type BadgeVariant } from "../ui/Badge";
import { Button } from "../ui/Button";
import {
  ApiKeySecretDialog,
  CreateApiKeyDialog,
  DeleteApiKeyDialog,
  RevokeApiKeyDialog,
} from "./ApiKeyDialogs";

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

type ApiKeyStatusLabel = "Active" | "Expired" | "Revoked";

function describeKeyStatus(key: ApiKey): {
  label: ApiKeyStatusLabel;
  variant: BadgeVariant;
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

function formatKeyDate(value: string | null): string {
  if (!value) {
    return "Never";
  }
  return value.slice(0, 10);
}

/**
 * Renders the API keys section on the endpoint detail page.
 *
 * Loads key metadata and provides create, revoke and delete actions. The raw
 * key returned by creation is kept in this component's memory only, shown in a
 * one-time dialog, and cleared when that dialog closes or the target changes.
 */
export function EndpointApiKeysSection({
  projectId,
  endpointId,
}: EndpointApiKeysSectionProps) {
  const [apiKeyState, setApiKeyState] = useState<ApiKeyListState>(
    INITIAL_API_KEY_LIST_STATE,
  );
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [revealedKey, setRevealedKey] = useState<CreatedApiKey | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ApiKey | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ApiKey | null>(null);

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

      const isCurrentRequest = () =>
        isMountedRef.current &&
        !controller.signal.aborted &&
        requestGenerationRef.current === generation &&
        activeTargetRef.current.projectId === targetProjectId &&
        activeTargetRef.current.endpointId === targetEndpointId;

      try {
        const keys = await api.apiKeys.list(
          targetProjectId,
          targetEndpointId,
          { signal: controller.signal },
        );

        if (!isCurrentRequest()) {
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
          !isCurrentRequest() ||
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

  // A target change closes every key dialog. The raw secret must never survive
  // a move to another endpoint or project.
  useEffect(() => {
    setIsCreateDialogOpen(false);
    setRevealedKey(null);
    setRevokeTarget(null);
    setDeleteTarget(null);
  }, [projectId, endpointId]);

  const hasTarget = Boolean(projectId && endpointId);
  const hasCurrentTargetState =
    !hasTarget ||
    (apiKeyState.projectId === projectId && apiKeyState.endpointId === endpointId);

  const visibleKeys = hasCurrentTargetState ? apiKeyState.items : [];
  const visibleError = hasCurrentTargetState ? apiKeyState.error : null;
  const showLoading =
    hasTarget && (!hasCurrentTargetState || apiKeyState.isLoading);

  function refreshKeys() {
    if (projectId && endpointId) {
      void loadApiKeys(projectId, endpointId);
    }
  }

  function handleKeyCreated(created: CreatedApiKey) {
    if (!projectId || !endpointId || created.endpointId !== endpointId) {
      return;
    }

    setRevealedKey(created);
    refreshKeys();
  }

  return (
    <>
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
            disabled={!hasTarget}
            onClick={() => setIsCreateDialogOpen(true)}
          >
            Create Key
          </Button>
        </div>

        {!hasTarget ? null : showLoading ? (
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
            <Button variant="secondary" size="sm" onClick={refreshKeys}>
              Retry
            </Button>
          </div>
        ) : visibleKeys.length === 0 ? (
          <div className="border border-border bg-surface-elevated p-8 text-center">
            <h3 className="font-display text-base font-semibold text-foreground">
              No API keys yet
            </h3>
            <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
              This endpoint is public. Mock requests do not need an API key.
              Create a key to require one.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto border border-border">
            <div className="hidden min-w-[46rem] grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_6rem_7rem_7rem_auto] items-center gap-3 border-b border-border bg-surface-elevated px-4 py-2 font-mono text-[11px] uppercase tracking-wider text-muted-foreground sm:grid">
              <span>Key Name</span>
              <span>Prefix</span>
              <span>Status</span>
              <span>Expires</span>
              <span>Created</span>
              <span className="text-right">Actions</span>
            </div>

            <ul aria-label="API keys" className="min-w-0 divide-y divide-border">
              {visibleKeys.map((key) => {
                const status = describeKeyStatus(key);

                return (
                  <li
                    key={key.id}
                    className="grid gap-3 p-4 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_6rem_7rem_7rem_auto] sm:items-center"
                  >
                    <div className="flex items-start justify-between gap-3 sm:block">
                      <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground sm:hidden">
                        Key
                      </span>
                      <p className="min-w-0 break-words text-sm font-medium text-foreground">
                        {key.name}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-3 sm:block">
                      <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground sm:hidden">
                        Prefix
                      </span>
                      <code className="inline-block max-w-full break-all font-mono text-xs text-muted-foreground">
                        {key.keyPrefix}
                      </code>
                    </div>

                    <div className="flex items-center justify-between gap-3 sm:block">
                      <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground sm:hidden">
                        Status
                      </span>
                      <Badge variant={status.variant}>{status.label}</Badge>
                    </div>

                    <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground sm:block">
                      <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground sm:hidden">
                        Expires
                      </span>
                      <span>{formatKeyDate(key.expiresAt)}</span>
                    </div>

                    <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground sm:block">
                      <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground sm:hidden">
                        Created
                      </span>
                      <span>{formatKeyDate(key.createdAt)}</span>
                    </div>

                    <div className="flex items-center gap-2 sm:justify-end">
                      <Button
                        variant="secondary"
                        size="sm"
                        className="h-9 flex-1 whitespace-nowrap sm:h-8 sm:flex-none"
                        aria-label={`Revoke ${key.name}`}
                        disabled={status.label === "Revoked"}
                        onClick={() => setRevokeTarget(key)}
                      >
                        Revoke
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        className="h-9 flex-1 whitespace-nowrap sm:h-8 sm:flex-none"
                        aria-label={`Delete ${key.name}`}
                        onClick={() => setDeleteTarget(key)}
                      >
                        Delete
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>

      <CreateApiKeyDialog
        projectId={projectId}
        endpointId={endpointId}
        open={isCreateDialogOpen}
        onOpenChange={setIsCreateDialogOpen}
        onCreated={handleKeyCreated}
      />

      <ApiKeySecretDialog
        apiKey={revealedKey}
        onClose={() => setRevealedKey(null)}
      />

      <RevokeApiKeyDialog
        projectId={projectId}
        endpointId={endpointId}
        apiKey={revokeTarget}
        open={revokeTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRevokeTarget(null);
          }
        }}
        onRevoked={() => {
          setRevokeTarget(null);
          refreshKeys();
        }}
      />

      <DeleteApiKeyDialog
        projectId={projectId}
        endpointId={endpointId}
        apiKey={deleteTarget}
        isOnlyKey={visibleKeys.length <= 1}
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
          }
        }}
        onDeleted={() => {
          setDeleteTarget(null);
          refreshKeys();
        }}
      />
    </>
  );
}
