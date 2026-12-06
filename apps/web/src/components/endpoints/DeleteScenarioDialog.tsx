"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { api, isApiError, type Scenario } from "../../lib/api";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";

export interface DeleteScenarioDialogProps {
  projectId: string | null;
  endpointId: string | null;
  routeId: string | null;
  scenario: Scenario | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted?: (scenarioId: string) => void;
}

export function DeleteScenarioDialog({
  projectId,
  endpointId,
  routeId,
  scenario,
  open,
  onOpenChange,
  onDeleted,
}: DeleteScenarioDialogProps) {
  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);
  const requestIdRef = useRef(0);
  const activeTargetRef = useRef<{
    projectId: string | null;
    endpointId: string | null;
    routeId: string | null;
    scenarioId: string | null;
  }>({
    projectId,
    endpointId,
    routeId,
    scenarioId: scenario?.id ?? null,
  });

  const [apiError, setApiError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useLayoutEffect(() => {
    activeTargetRef.current = {
      projectId,
      endpointId,
      routeId,
      scenarioId: scenario?.id ?? null,
    };
  }, [projectId, endpointId, routeId, scenario?.id]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    requestIdRef.current += 1;
    isSubmittingRef.current = false;
    setIsSubmitting(false);
    setApiError(null);
  }, [open, projectId, endpointId, routeId, scenario?.id]);

  async function handleConfirmDelete() {
    if (
      !projectId ||
      !endpointId ||
      !routeId ||
      !scenario ||
      scenario.isDefault ||
      isSubmittingRef.current
    ) {
      return;
    }

    const targetProjectId = projectId;
    const targetEndpointId = endpointId;
    const targetRouteId = routeId;
    const targetScenarioId = scenario.id;
    const requestId = ++requestIdRef.current;

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setApiError(null);

    try {
      await api.scenarios.delete(
        targetProjectId,
        targetEndpointId,
        targetRouteId,
        targetScenarioId,
      );

      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeTargetRef.current.projectId === targetProjectId &&
        activeTargetRef.current.endpointId === targetEndpointId &&
        activeTargetRef.current.routeId === targetRouteId &&
        activeTargetRef.current.scenarioId === targetScenarioId;

      if (!isCurrentRequest) {
        return;
      }

      onOpenChange(false);
      onDeleted?.(targetScenarioId);
    } catch (error) {
      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeTargetRef.current.projectId === targetProjectId &&
        activeTargetRef.current.endpointId === targetEndpointId &&
        activeTargetRef.current.routeId === targetRouteId &&
        activeTargetRef.current.scenarioId === targetScenarioId;

      if (isCurrentRequest) {
        setApiError(
          isApiError(error)
            ? error.message
            : "Failed to delete scenario. Please try again.",
        );
      }
    } finally {
      if (isMountedRef.current && requestIdRef.current === requestId) {
        isSubmittingRef.current = false;
        setIsSubmitting(false);
      }
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      eyebrow="Danger Zone"
      title="Delete Conditional Scenario?"
      description="This action is permanent and cannot be undone."
      closeOnEscape={!isSubmitting}
      closeOnBackdropClick={!isSubmitting}
      hideCloseButton={isSubmitting}
      footer={
        <>
          <Button
            variant="secondary"
            disabled={isSubmitting}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={
              !projectId ||
              !endpointId ||
              !routeId ||
              !scenario ||
              scenario.isDefault
            }
            loading={isSubmitting}
            loadingText="Deleting..."
            onClick={() => void handleConfirmDelete()}
          >
            Delete Scenario
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-2 border border-error/40 bg-error/10 p-3 text-xs text-foreground">
          <p>
            You are about to permanently delete{" "}
            <span className="font-mono font-semibold text-error">
              {scenario?.name ?? "this scenario"}
            </span>
            .
          </p>
          <p className="text-muted-foreground">
            This deletion is permanent and removes all matching conditions for
            this scenario. The route&rsquo;s default scenario cannot be deleted.
          </p>
        </div>

        {apiError && (
          <div
            role="alert"
            className="border border-error/50 bg-error/10 px-3 py-2 text-xs text-error"
          >
            {apiError}
          </div>
        )}
      </div>
    </Dialog>
  );
}
