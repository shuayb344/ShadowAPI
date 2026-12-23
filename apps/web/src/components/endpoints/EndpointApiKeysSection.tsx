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
import { Ban, Trash2 } from "lucide-react";

import { ActionRail, ActionRailDivider } from "../ui/ActionRail";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { OverflowMenu } from "../ui/OverflowMenu";
import { Skeleton } from "../ui/Skeleton";
import {
  ApiKeySecretDialog,
  CreateApiKeyDialog,
  DeleteApiKeyDialog,
  RevokeApiKeyDialog,
} from "./ApiKeyDialogs";

export interface ApiKeySummary {
  activeCount: number;
  totalCount: number;
}

export interface EndpointApiKeysSectionProps {
  projectId: string | null;
  endpointId: string | null;
  onSummaryChange?: (summary: ApiKeySummary | null) => void;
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
  onSummaryChange,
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

  useEffect(() => {
    if (!onSummaryChange) {
      return;
    }
    if (!hasTarget || showLoading || visibleError) {
      onSummaryChange(null);
      return;
    }
    const activeCount = visibleKeys.filter(
      (key) => describeKeyStatus(key).label === "Active",
    ).length;
    onSummaryChange({ activeCount, totalCount: visibleKeys.length });
  }, [hasTarget, onSummaryChange, showLoading, visibleError, visibleKeys]);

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
        className="min-w-0"
      >
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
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
            className="h-10 w-full shrink-0 px-4 whitespace-nowrap sm:w-auto sm:px-3 lg:h-8"
            disabled={!hasTarget}
            onClick={() => setIsCreateDialogOpen(true)}
          >
            Create Key
          </Button>
        </div>

        {!hasTarget ? null : showLoading ? (
          <div role="status" className="divide-y divide-border">
            <span className="sr-only">Loading API keys...</span>
            {Array.from({ length: 2 }).map((_, index) => (
              <div key={index} className="flex items-center justify-between gap-4 px-4 py-4 sm:px-5">
                <div className="space-y-2">
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="h-3.5 w-48" />
                </div>
                <Skeleton className="h-8 w-20" />
              </div>
            ))}
          </div>
        ) : visibleError ? (
          <div className="space-y-4 p-4 sm:p-5">
            <Alert variant="error" description={visibleError} />
            <Button
              variant="secondary"
              size="sm"
              className="h-9 sm:h-8"
              onClick={refreshKeys}
            >
              Retry
            </Button>
          </div>
        ) : visibleKeys.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <h4 className="type-card-title text-foreground">
              No API keys yet
            </h4>
            <p className="type-supporting mx-auto mt-1 max-w-md">
              This endpoint is public. Mock requests do not need an API key.
              Create a key to require one.
            </p>
          </div>
        ) : (
          <table
            role="table"
            className="block w-full border-collapse text-left text-sm"
            aria-label="API keys"
          >
            <thead role="rowgroup" className="sr-only">
              <tr role="row">
                <th role="columnheader" scope="col">
                  Key Name and Status
                </th>
                <th role="columnheader" scope="col">
                  Prefix and Dates
                </th>
                <th role="columnheader" scope="col">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup" className="block divide-y divide-border">
              {visibleKeys.map((key) => {
                const status = describeKeyStatus(key);
                const isRevoked = status.label === "Revoked";

                return (
                  <tr
                    key={key.id}
                    role="row"
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-4 py-3 sm:px-5 lg:grid-cols-[minmax(0,1fr)_auto_auto] lg:gap-4"
                  >
                    <td
                      role="cell"
                      className="col-start-1 row-start-1 flex min-h-10 min-w-0 items-center p-0 md:min-h-9 lg:min-h-0"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          title={key.name}
                          className="min-w-0 break-words text-sm font-medium text-foreground lg:truncate"
                        >
                          {key.name}
                        </span>
                        <Badge variant={status.variant} className="shrink-0">
                          {status.label}
                        </Badge>
                      </div>
                    </td>

                    <td
                      role="cell"
                      className="col-span-2 row-start-2 block min-w-0 p-0 lg:col-span-1 lg:col-start-2 lg:row-start-1"
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground lg:flex-nowrap">
                        <code
                          title={key.keyPrefix}
                          className="type-code min-w-0 max-w-full break-all text-muted-foreground sm:truncate sm:break-normal lg:max-w-[14rem]"
                        >
                          {key.keyPrefix}
                        </code>
                        <span aria-hidden="true" className="text-border-strong">
                          ·
                        </span>
                        <span className="whitespace-nowrap">
                          Expires {formatKeyDate(key.expiresAt)}
                        </span>
                        <span aria-hidden="true" className="text-border-strong">
                          ·
                        </span>
                        <span className="whitespace-nowrap">
                          Created {formatKeyDate(key.createdAt)}
                        </span>
                      </div>
                    </td>

                    <td
                      role="cell"
                      className="col-start-2 row-start-1 block shrink-0 p-0 lg:col-start-3"
                    >
                      <div className="flex items-center justify-end">
                        <span className="hidden md:inline-flex">
                          <ActionRail emphasis>
                            <button
                              type="button"
                              className="inline-flex h-9 cursor-pointer items-center justify-center px-2.5 whitespace-nowrap text-xs font-medium text-warning transition-colors duration-150 motion-reduce:transition-none select-none hover:bg-warning-bg active:bg-warning-bg disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent disabled:active:bg-transparent lg:h-8 lg:px-3"
                              aria-label={`Revoke ${key.name}`}
                              disabled={isRevoked}
                              onClick={() => setRevokeTarget(key)}
                            >
                              Revoke
                            </button>
                            <ActionRailDivider />
                            <button
                              type="button"
                              className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 px-2.5 whitespace-nowrap text-xs font-medium text-destructive transition-colors duration-150 motion-reduce:transition-none select-none hover:bg-destructive-bg active:bg-destructive-bg sm:w-9 sm:px-0 sm:text-muted-foreground sm:hover:text-destructive lg:h-8 lg:w-8"
                              aria-label={`Delete ${key.name}`}
                              title={`Delete ${key.name}`}
                              onClick={() => setDeleteTarget(key)}
                            >
                              <Trash2
                                className="h-[15px] w-[15px] shrink-0"
                                aria-hidden="true"
                              />
                              <span className="sm:hidden">Delete</span>
                            </button>
                          </ActionRail>
                        </span>

                        <OverflowMenu
                          triggerLabel={`More actions for ${key.name}`}
                          triggerClassName="md:hidden"
                          items={[
                            {
                              id: "revoke",
                              label: "Revoke",
                              icon: <Ban className="h-3.5 w-3.5 text-muted-foreground" />,
                              disabled: isRevoked,
                              onSelect: () => setRevokeTarget(key),
                            },
                            {
                              id: "delete",
                              label: "Delete",
                              icon: <Trash2 className="h-3.5 w-3.5" />,
                              tone: "destructive",
                              separatorBefore: true,
                              onSelect: () => setDeleteTarget(key),
                            },
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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
