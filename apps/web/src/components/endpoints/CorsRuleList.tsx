"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";

import { api, isApiError } from "../../lib/api";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { IconButton } from "../ui/IconButton";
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
}

function formatDate(value: string): string {
  return value.slice(0, 10);
}

/** Lists CORS rules for an endpoint. Shows loading, empty, and error states. */
export function CorsRuleList({
  projectId,
  endpointId,
  refreshToken = 0,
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

  if (error && rules.length === 0) {
    return (
      <>
        <section aria-labelledby="cors-rules-heading" className="space-y-4 mt-8 border-t border-border pt-8">
          <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1">
                <h3 id="cors-rules-heading" className="type-card-title text-foreground">CORS Rules</h3>
            </div>
            <Button variant="primary" size="sm" className="h-10 w-full shrink-0 px-4 whitespace-nowrap sm:h-8 sm:w-auto sm:px-3" disabled={maxReached} onClick={() => setIsCreateDialogOpen(true)}>
              Add CORS Rule
            </Button>
          </div>
          <div className="space-y-4 border border-error-border bg-error-bg p-4">
            <p role="alert" className="text-sm text-error">{error}</p>
            <Button variant="secondary" size="sm" onClick={refreshRules}>Retry</Button>
          </div>
        </section>
        {createDialog}
        {deleteDialog}
      </>
    );
  }

  if (isLoading && rules.length === 0) {
    return (
      <>
        <section aria-labelledby="cors-rules-heading" className="space-y-4 mt-8 border-t border-border pt-8">
          <div className="border-b border-border pb-4">
            <h3 id="cors-rules-heading" className="type-card-title text-foreground">CORS Rules</h3>
          </div>
          <div role="status" className="py-6 text-sm font-medium text-muted-foreground">Loading CORS rules...</div>
        </section>
        {createDialog}
        {deleteDialog}
      </>
    );
  }

  if (rules.length === 0) {
    return (
      <>
        <section aria-labelledby="cors-rules-heading" className="space-y-4 mt-8 border-t border-border pt-8">
          <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1">
                <h3 id="cors-rules-heading" className="type-card-title text-foreground">CORS Rules</h3>
              <p className="type-supporting mt-1">Allowed browser origins for cross-origin requests to this endpoint.</p>
            </div>
            <Button variant="primary" size="sm" className="h-10 w-full shrink-0 px-4 whitespace-nowrap sm:h-8 sm:w-auto sm:px-3" disabled={maxReached} onClick={() => setIsCreateDialogOpen(true)}>
              Add CORS Rule
            </Button>
          </div>
          <div className="border border-border bg-surface-elevated p-8 text-center">
            <h3 className="type-card-title text-foreground">{maxReached ? "Maximum of 50 CORS rules reached" : "No CORS rules yet"}</h3>
            <p className="type-supporting mx-auto mt-1 max-w-md">
              {maxReached ? "Remove existing rules to add more." : "Add an allowed origin to permit browser requests from that site."}
            </p>
          </div>
        </section>
        {createDialog}
        {deleteDialog}
      </>
    );
  }

  return (
    <>
      <section aria-labelledby="cors-rules-heading" className="space-y-4 mt-8 border-t border-border pt-8">
        <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">
            <h3 id="cors-rules-heading" className="type-card-title text-foreground">CORS Rules</h3>
            <p className="type-supporting mt-1">Allowed browser origins for cross-origin requests to this endpoint.</p>
          </div>
          <Button variant="primary" size="sm" className="h-10 w-full shrink-0 px-4 whitespace-nowrap sm:h-8 sm:w-auto sm:px-3" disabled={maxReached} onClick={() => setIsCreateDialogOpen(true)}>
            Add CORS Rule
          </Button>
        </div>

        {error ? (
          <div className="border border-error-border bg-error-bg p-4">
            <p role="alert" className="text-sm text-error">{error}</p>
          </div>
        ) : null}
        {maxReached ? (
          <p className="type-supporting mt-1 text-warning">Maximum of 50 CORS rules reached. Remove existing rules to add more.</p>
        ) : null}

        <div className="shadowapi-scrollbar overflow-x-auto border border-border">
          <table className="w-full table-fixed border-collapse text-left text-sm" aria-label="CORS rules">
            <colgroup>
              <col className="w-[40%]" />
              <col className="w-[25%]" />
              <col className="w-[25%]" />
              <col className="w-[10%]" />
            </colgroup>
            <thead>
              <tr className="border-b border-border bg-surface-elevated text-left">
                <th scope="col" className="type-technical-label px-3 py-3 font-semibold">Origin</th>
                <th scope="col" className="type-technical-label px-3 py-3 font-semibold whitespace-nowrap">Credentials</th>
                <th scope="col" className="type-technical-label px-3 py-3 font-semibold whitespace-nowrap">Created</th>
                <th scope="col" className="type-technical-label px-3 py-3 text-right font-semibold whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border bg-surface">
              {rules.map((rule) => (
                <tr key={rule.id} className="align-middle transition-colors hover:bg-surface-hover">
                  <td className="max-w-0 px-3 py-3.5 align-middle">
                    <span className="type-code block truncate text-foreground" title={rule.origin}>{rule.origin}</span>
                  </td>
                  <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                    <Badge variant={rule.allowCredentials ? "success" : "outline"}>
                      {rule.allowCredentials ? "Credentials" : "No credentials"}
                    </Badge>
                  </td>
                  <td className="type-code px-3 py-3.5 align-middle whitespace-nowrap text-muted-foreground">
                    <time dateTime={rule.createdAt}>{formatDate(rule.createdAt)}</time>
                  </td>
                  <td className="px-3 py-3.5 align-middle">
                    <div className="flex justify-end">
                      <IconButton
                        tone="destructive"
                        aria-label={`Delete CORS rule for ${rule.origin}`}
                        title={`Delete ${rule.origin}`}
                        onClick={() => setDeleteTarget(rule)}
                      >
                        <Trash2 className="h-[15px] w-[15px]" aria-hidden="true" />
                      </IconButton>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {createDialog}
      {deleteDialog}
    </>
  );
}
