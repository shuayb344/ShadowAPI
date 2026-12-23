"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";

import { api, isApiError } from "../../lib/api";
import { Alert } from "../ui/Alert";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
import { OverflowMenu } from "../ui/OverflowMenu";
import { Skeleton } from "../ui/Skeleton";
import { CreateCorsRuleDialog } from "./CreateCorsRuleDialog";
import { DeleteCorsRuleDialog } from "./DeleteCorsRuleDialog";

export interface CorsRule {
  id: string;
  endpointId: string;
  origin: string;
  allowCredentials: boolean;
  createdAt: string;
}

export interface CorsRuleListProps {
  projectId: string | null;
  endpointId: string | null;
  /** Increment after a successful creation outside this component to reload. */
  refreshToken?: number;
  onSummaryChange?: (ruleCount: number | null) => void;
}

function formatDate(value: string): string {
  return value.slice(0, 10);
}

function renderWrappableOrigin(origin: string) {
  const parts = origin.split(/([/.])/);
  return parts.map((part, index) => (
    <Fragment key={`${index}-${part}`}>
      {part}
      {(part === "/" || part === ".") && <wbr />}
    </Fragment>
  ));
}

/** Lists CORS rules for an endpoint. Shows loading, empty, and error states. */
export function CorsRuleList({
  projectId,
  endpointId,
  refreshToken = 0,
  onSummaryChange,
}: CorsRuleListProps) {
  const [rules, setRules] = useState<CorsRule[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [maxReached, setMaxReached] = useState(false);
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CorsRule | null>(null);

  const isMountedRef = useRef(true);
  const activeTargetRef = useRef<{ projectId: string | null; endpointId: string | null }>({
    projectId,
    endpointId,
  });
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestGenerationRef = useRef(0);
  const appliedRefreshTokenRef = useRef(refreshToken);

  useLayoutEffect(() => {
    activeTargetRef.current = { projectId, endpointId };
  }, [projectId, endpointId]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadRules = useCallback(
    async (targetProjectId: string, targetEndpointId: string) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const generation = ++requestGenerationRef.current;

      const isCurrentRequest = () =>
        isMountedRef.current &&
        requestGenerationRef.current === generation &&
        abortControllerRef.current === controller &&
        activeTargetRef.current.projectId === targetProjectId &&
        activeTargetRef.current.endpointId === targetEndpointId;

      setIsLoading(true);
      setError(null);

      try {
        const list = await api.cors.list(targetProjectId, targetEndpointId, {
          signal: controller.signal,
        });

        if (!isCurrentRequest()) {
          return;
        }

        setMaxReached(list.length >= 50);
        setRules(list);
      } catch (err) {
        if (!isCurrentRequest()) {
          return;
        }

        if (isApiError(err) && err.message?.includes("at most 50")) {
          setMaxReached(true);
          setRules([]);
        } else {
          setError(
            isApiError(err) ? err.message : "Failed to load CORS rules.",
          );
        }
      } finally {
        if (isCurrentRequest()) {
          abortControllerRef.current = null;
          setIsLoading(false);
        }
      }
    },
    [],
  );

  const refreshRules = useCallback(() => {
    if (projectId && endpointId) {
      void loadRules(projectId, endpointId);
    }
  }, [endpointId, loadRules, projectId]);

  useEffect(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    requestGenerationRef.current += 1;
    appliedRefreshTokenRef.current = refreshToken;
    setIsCreateDialogOpen(false);
    setDeleteTarget(null);

    if (!projectId || !endpointId) {
      setRules([]);
      setMaxReached(false);
      setError(null);
      setIsLoading(false);
      return;
    }

    void loadRules(projectId, endpointId);

    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      requestGenerationRef.current += 1;
    };
  }, [endpointId, loadRules, projectId, refreshToken]);

  // A parent can request a reload by changing refreshToken. Use a ref for the
  // value already applied so initial mount and target changes do not loop.
  useEffect(() => {
    if (appliedRefreshTokenRef.current === refreshToken) {
      return;
    }
    appliedRefreshTokenRef.current = refreshToken;
    refreshRules();
  }, [refreshRules, refreshToken]);

  useEffect(() => {
    if (!onSummaryChange) {
      return;
    }
    if (!projectId || !endpointId || isLoading || (error && rules.length === 0)) {
      onSummaryChange(null);
      return;
    }
    onSummaryChange(rules.length);
  }, [endpointId, error, isLoading, onSummaryChange, projectId, rules.length]);

  if (!projectId || !endpointId) {
    return null;
  }

  const deleteDialog = (
    <DeleteCorsRuleDialog
      projectId={projectId}
      endpointId={endpointId}
      rule={deleteTarget}
      open={deleteTarget !== null}
      onOpenChange={(open) => {
        if (!open) {
          setDeleteTarget(null);
        }
      }}
      onDeleted={() => {
        setDeleteTarget(null);
        refreshRules();
      }}
    />
  );

  const createDialog = (
    <CreateCorsRuleDialog
      projectId={projectId}
      endpointId={endpointId}
      open={isCreateDialogOpen}
      onOpenChange={setIsCreateDialogOpen}
      onCreated={refreshRules}
    />
  );

  return (
    <>
      <section aria-labelledby="cors-rules-heading" className="min-w-0">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div className="min-w-0 flex-1">
            <h3 id="cors-rules-heading" className="type-card-title text-foreground">
              CORS Rules
            </h3>
            <p className="type-supporting mt-1">
              Allowed browser origins for cross-origin requests to this endpoint.
            </p>
          </div>
          <Button
            variant="primary"
            size="sm"
            className="h-10 w-full shrink-0 px-4 whitespace-nowrap sm:w-auto sm:px-3 lg:h-8"
            disabled={maxReached}
            onClick={() => setIsCreateDialogOpen(true)}
          >
            Add CORS Rule
          </Button>
        </div>

        {error && rules.length === 0 ? (
          <div className="space-y-4 p-4 sm:p-5">
            <Alert variant="error" description={error} />
            <Button
              variant="secondary"
              size="sm"
              className="h-9 sm:h-8"
              onClick={refreshRules}
            >
              Retry
            </Button>
          </div>
        ) : isLoading && rules.length === 0 ? (
          <div role="status" className="divide-y divide-border">
            <span className="sr-only">Loading CORS rules...</span>
            {Array.from({ length: 2 }).map((_, index) => (
              <div key={index} className="flex items-center justify-between gap-4 px-4 py-4 sm:px-5">
                <Skeleton className="h-4 w-56" />
                <Skeleton className="h-8 w-8" />
              </div>
            ))}
          </div>
        ) : rules.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <h4 className="type-card-title text-foreground">
              {maxReached ? "Maximum of 50 CORS rules reached" : "No CORS rules yet"}
            </h4>
            <p className="type-supporting mx-auto mt-1 max-w-md">
              {maxReached
                ? "Remove existing rules to add more."
                : "Add an allowed origin to permit browser requests from that site."}
            </p>
          </div>
        ) : (
          <>
            {(error || maxReached) && (
              <div className="space-y-3 border-b border-border p-4 sm:px-5">
                {error ? <Alert variant="error" description={error} /> : null}
                {maxReached ? (
                  <Alert
                    variant="warning"
                    description="Maximum of 50 CORS rules reached. Remove existing rules to add more."
                  />
                ) : null}
              </div>
            )}

            <table
              role="table"
              className="block w-full border-collapse text-left text-sm"
              aria-label="CORS rules"
            >
              <thead role="rowgroup" className="sr-only">
                <tr role="row">
                  <th role="columnheader" scope="col">
                    Origin
                  </th>
                  <th role="columnheader" scope="col">
                    Credentials and Created
                  </th>
                  <th role="columnheader" scope="col">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup" className="block divide-y divide-border">
                {rules.map((rule) => (
                  <tr
                    key={rule.id}
                    role="row"
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1.5 px-4 py-3 sm:px-5 lg:grid-cols-[minmax(0,1fr)_auto_auto] lg:items-center lg:gap-4"
                  >
                    <td
                      role="cell"
                      className="col-start-1 row-start-1 flex min-h-10 min-w-0 items-center p-0 md:min-h-8 lg:block lg:min-h-0"
                    >
                      <span
                        title={rule.origin}
                        className="type-code block min-w-0 whitespace-normal break-words text-foreground lg:truncate"
                      >
                        {renderWrappableOrigin(rule.origin)}
                      </span>
                    </td>

                    <td
                      role="cell"
                      className="col-span-2 row-start-2 block p-0 lg:col-span-1 lg:col-start-2 lg:row-start-1"
                    >
                      <div className="flex flex-wrap items-center gap-2.5 lg:gap-3">
                        <Badge
                          variant={rule.allowCredentials ? "success" : "outline"}
                          className="shrink-0"
                        >
                          {rule.allowCredentials ? "Credentials" : "No credentials"}
                        </Badge>
                        <time
                          dateTime={rule.createdAt}
                          className="type-code whitespace-nowrap text-muted-foreground"
                        >
                          {formatDate(rule.createdAt)}
                        </time>
                      </div>
                    </td>

                    <td
                      role="cell"
                      className="col-start-2 row-start-1 block shrink-0 self-start p-0 lg:col-start-3 lg:self-auto"
                    >
                      <div className="flex items-center justify-end">
                        <span className="hidden md:inline-flex">
                          <IconButton
                            tone="destructive-hover"
                            className="h-8 w-8"
                            aria-label={`Delete CORS rule for ${rule.origin}`}
                            title={`Delete ${rule.origin}`}
                            onClick={() => setDeleteTarget(rule)}
                          >
                            <Trash2 className="h-[15px] w-[15px]" aria-hidden="true" />
                          </IconButton>
                        </span>

                        <OverflowMenu
                          triggerLabel={`More actions for CORS rule ${rule.origin}`}
                          triggerClassName="md:hidden"
                          items={[
                            {
                              id: "delete",
                              label: "Delete",
                              icon: <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />,
                              tone: "destructive",
                              onSelect: () => setDeleteTarget(rule),
                            },
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>
      {createDialog}
      {deleteDialog}
    </>
  );
}
