"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { api, isApiError } from "../../lib/api";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import type { CorsRule } from "./CorsRuleList";

export interface DeleteCorsRuleDialogProps {
  projectId: string | null;
  endpointId: string | null;
  rule: CorsRule | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted?: (ruleId: string) => void;
}

export function DeleteCorsRuleDialog({
  projectId,
  endpointId,
  rule,
  open,
  onOpenChange,
  onDeleted,
}: DeleteCorsRuleDialogProps) {
  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);
  const requestIdRef = useRef(0);
  const activeTargetRef = useRef<{
    projectId: string | null;
    endpointId: string | null;
    ruleId: string | null;
  }>({
    projectId,
    endpointId,
    ruleId: rule?.id ?? null,
  });

  const [apiError, setApiError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useLayoutEffect(() => {
    activeTargetRef.current = {
      projectId,
      endpointId,
      ruleId: rule?.id ?? null,
    };
  }, [projectId, endpointId, rule?.id]);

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
  }, [open, projectId, endpointId, rule?.id]);

  async function handleConfirmDelete() {
    if (!projectId || !endpointId || !rule || isSubmittingRef.current) {
      return;
    }

    const targetProjectId = projectId;
    const targetEndpointId = endpointId;
    const targetRuleId = rule.id;
    const requestId = ++requestIdRef.current;

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setApiError(null);

    try {
      await api.cors.delete(targetProjectId, targetEndpointId, targetRuleId);

      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeTargetRef.current.projectId === targetProjectId &&
        activeTargetRef.current.endpointId === targetEndpointId &&
        activeTargetRef.current.ruleId === targetRuleId;

      if (!isCurrentRequest) {
        return;
      }

      onOpenChange(false);
      onDeleted?.(targetRuleId);
    } catch (error) {
      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeTargetRef.current.projectId === targetProjectId &&
        activeTargetRef.current.endpointId === targetEndpointId &&
        activeTargetRef.current.ruleId === targetRuleId;

      if (isCurrentRequest) {
        setApiError(
          isApiError(error)
            ? error.message
            : "Failed to delete CORS rule. Please try again.",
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
      title="Delete CORS Rule?"
      description="This origin will no longer be allowed to make cross-origin requests to this endpoint."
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
            disabled={!projectId || !endpointId || !rule}
            loading={isSubmitting}
            loadingText="Deleting..."
            onClick={() => void handleConfirmDelete()}
          >
            Delete Rule
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-2 border border-error/40 bg-error/10 p-3 text-xs text-foreground">
          <p>
            You are about to delete{" "}
            <span className="font-mono font-semibold text-error">
              {rule?.origin ?? "this origin"}
            </span>
            .
          </p>
          <p className="text-muted-foreground">
            This origin will no longer be allowed to make cross-origin
            requests to this endpoint.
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
