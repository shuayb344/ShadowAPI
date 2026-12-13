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
import { Trash2 } from "lucide-react";

import { ActionRail, ActionRailDivider } from "../ui/ActionRail";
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
        className="space-y-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1">
            <h3
              id="endpoint-api-keys-heading"
              className="type-card-title text-foreground"
            >
              API Keys
            </h3>
            <p className="type-supporting mt-1">
              Keys protect this endpoint. Callers send a key in{" "}
              <code className="type-code">x-api-key</code> or{" "}
              <code className="type-code">Authorization: Bearer</code>.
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
          <div className="space-y-4 border border-error-border bg-error-bg p-4">
            <p role="alert" className="text-sm text-error">
              {visibleError}
            </p>
            <Button variant="secondary" size="sm" onClick={refreshKeys}>
              Retry
            </Button>
          </div>
        ) : visibleKeys.length === 0 ? (
          <div className="border border-border bg-surface-elevated p-8 text-center">
            <h4 className="type-card-title text-foreground">
              No API keys yet
            </h4>
            <p className="type-supporting mx-auto mt-1 max-w-md">
              This endpoint is public. Mock requests do not need an API key.
              Create a key to require one.
            </p>
          </div>
        ) : (
          <>
            <div className="border border-border sm:hidden">
              <ul aria-label="API keys" className="min-w-0 divide-y divide-border">
                {visibleKeys.map((key) => {
                  const status = describeKeyStatus(key);
                  const isRevoked = status.label === "Revoked";

                  return (
                    <li
                      key={key.id}
                      className="grid gap-3 p-4 transition-colors hover:bg-surface-hover"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <span className="type-technical-label">Key</span>
                        <p className="min-w-0 break-words text-sm font-medium text-foreground">
                          {key.name}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-3">
                        <span className="type-technical-label">Prefix</span>
                        <code className="type-code inline-block max-w-full break-all text-muted-foreground">
                          {key.keyPrefix}
                        </code>
                      </div>

                      <div className="flex items-center justify-between gap-3">
                        <span className="type-technical-label">Status</span>
                        <Badge variant={status.variant}>{status.label}</Badge>
                      </div>

                      <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                        <span className="type-technical-label">Expires</span>
                        <span>{formatKeyDate(key.expiresAt)}</span>
                      </div>

                      <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                        <span className="type-technical-label">Created</span>
                        <span>{formatKeyDate(key.createdAt)}</span>
                      </div>

                      <div className="flex items-center border-t border-border pt-3">
                        {/* One rail: full-width 40px touch cells on mobile, the
                            approved 32px icon rail from sm up. */}
                        <ActionRail emphasis className="w-full">
                          <button
                            type="button"
                            className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center px-3 whitespace-nowrap text-xs font-medium text-warning transition-colors duration-150 motion-reduce:transition-none select-none hover:bg-warning-bg active:bg-warning-bg disabled:cursor-not-allowed disabled:opacity-50"
                            aria-label={`Revoke ${key.name}`}
                            disabled={isRevoked}
                            onClick={() => setRevokeTarget(key)}
                          >
                            Revoke
                          </button>
                          <ActionRailDivider />
                          <button
                            type="button"
                            className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 px-3 whitespace-nowrap text-xs font-medium text-destructive transition-colors duration-150 motion-reduce:transition-none select-none hover:bg-destructive-bg active:bg-destructive-bg"
                            aria-label={`Delete ${key.name}`}
                            title={`Delete ${key.name}`}
                            onClick={() => setDeleteTarget(key)}
                          >
                            <Trash2
                              className="h-[15px] w-[15px] shrink-0"
                              aria-hidden="true"
                            />
                            <span>Delete</span>
                          </button>
                        </ActionRail>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="shadowapi-scrollbar hidden overflow-x-auto border border-border sm:block">
              <table
                className="w-full table-fixed border-collapse text-left text-sm"
                aria-label="API keys"
              >
                <colgroup>
                  <col className="w-[20%]" />
                  <col className="w-[22%]" />
                  <col className="w-[12%]" />
                  <col className="w-[13%]" />
                  <col className="w-[18%]" />
                  <col className="w-[15%]" />
                </colgroup>
                <thead>
                  <tr className="border-b border-border bg-surface-elevated text-left">
                    <th
                      scope="col"
                      className="type-technical-label px-3 py-3 font-semibold whitespace-nowrap"
                    >
                      Key Name
                    </th>
                    <th
                      scope="col"
                      className="type-technical-label px-3 py-3 font-semibold whitespace-nowrap"
                    >
                      Prefix
                    </th>
                    <th
                      scope="col"
                      className="type-technical-label px-3 py-3 font-semibold whitespace-nowrap"
                    >
                      Status
                    </th>
                    <th
                      scope="col"
                      className="type-technical-label px-3 py-3 font-semibold whitespace-nowrap"
                    >
                      Expires
                    </th>
                    <th
                      scope="col"
                      className="type-technical-label px-3 py-3 font-semibold whitespace-nowrap"
                    >
                      Created
                    </th>
                    <th
                      scope="col"
                      className="type-technical-label px-3 py-3 text-right font-semibold whitespace-nowrap"
                    >
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-surface">
                  {visibleKeys.map((key) => {
                    const status = describeKeyStatus(key);
                    const isRevoked = status.label === "Revoked";

                    return (
                      <tr
                        key={key.id}
                        className="align-middle transition-colors hover:bg-surface-hover"
                      >
                        <td className="px-3 py-3.5 align-middle">
                          <span className="block break-words text-sm font-medium text-foreground">
                            {key.name}
                          </span>
                        </td>
                        <td className="px-3 py-3.5 align-middle">
                          <code className="type-code inline-block max-w-full break-all text-muted-foreground">
                            {key.keyPrefix}
                          </code>
                        </td>
                        <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                          <Badge variant={status.variant}>{status.label}</Badge>
                        </td>
                        <td className="px-3 py-3.5 align-middle whitespace-nowrap text-xs text-muted-foreground">
                          {formatKeyDate(key.expiresAt)}
                        </td>
                        <td className="px-3 py-3.5 align-middle whitespace-nowrap text-xs text-muted-foreground">
                          {formatKeyDate(key.createdAt)}
                        </td>
                        <td className="px-3 py-3.5 align-middle">
                          <div className="flex justify-end">
                            <ActionRail emphasis>
                              <button
                                type="button"
                                className="inline-flex h-8 cursor-pointer items-center justify-center px-3 whitespace-nowrap text-xs font-medium text-warning transition-colors duration-150 motion-reduce:transition-none select-none hover:bg-warning-bg active:bg-warning-bg disabled:cursor-not-allowed disabled:opacity-50"
                                aria-label={`Revoke ${key.name}`}
                                disabled={isRevoked}
                                onClick={() => setRevokeTarget(key)}
                              >
                                Revoke
                              </button>
                              <ActionRailDivider />
                              <button
                                type="button"
                                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center text-destructive transition-colors duration-150 motion-reduce:transition-none select-none hover:bg-destructive-bg active:bg-destructive-bg"
                                aria-label={`Delete ${key.name}`}
                                title={`Delete ${key.name}`}
                                onClick={() => setDeleteTarget(key)}
                              >
                                <Trash2
                                  className="h-[15px] w-[15px] shrink-0"
                                  aria-hidden="true"
                                />
                              </button>
                            </ActionRail>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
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
