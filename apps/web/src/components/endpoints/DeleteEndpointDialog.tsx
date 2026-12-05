"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { api, isApiError, type Endpoint } from "../../lib/api";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Input } from "../ui/Input";

export interface DeleteEndpointDialogProps {
  projectId: string | null;
  endpoint: Endpoint | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted?: (endpointId: string) => void;
}

export function DeleteEndpointDialog({
  projectId,
  endpoint,
  open,
  onOpenChange,
  onDeleted,
}: DeleteEndpointDialogProps) {
  const formId = useId();
  const formRef = useRef<HTMLFormElement | null>(null);
  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);
  const requestIdRef = useRef(0);
  const activeTargetRef = useRef<{
    projectId: string | null;
    endpointId: string | null;
  }>({
    projectId,
    endpointId: endpoint?.id ?? null,
  });

  const [confirmationText, setConfirmationText] = useState("");
  const [apiError, setApiError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    activeTargetRef.current = {
      projectId,
      endpointId: endpoint?.id ?? null,
    };
    requestIdRef.current += 1;
    isSubmittingRef.current = false;
    setIsSubmitting(false);
    setConfirmationText("");
    setApiError(null);

    if (open) {
      formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
    }
  }, [open, projectId, endpoint?.id]);

  const isConfirmationMatch = Boolean(
    projectId && endpoint && confirmationText === endpoint.name,
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (
      !projectId ||
      !endpoint ||
      !isConfirmationMatch ||
      isSubmittingRef.current
    ) {
      return;
    }

    const targetProjectId = projectId;
    const targetEndpointId = endpoint.id;
    const requestId = ++requestIdRef.current;
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setApiError(null);

    try {
      await api.endpoints.delete(targetProjectId, targetEndpointId);

      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeTargetRef.current.projectId === targetProjectId &&
        activeTargetRef.current.endpointId === targetEndpointId;

      if (!isCurrentRequest) {
        return;
      }

      onOpenChange(false);
      onDeleted?.(targetEndpointId);
    } catch (error) {
      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeTargetRef.current.projectId === targetProjectId &&
        activeTargetRef.current.endpointId === targetEndpointId;

      if (isCurrentRequest) {
        setApiError(
          isApiError(error)
            ? error.message
            : "Failed to delete endpoint. Please try again.",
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
      title="Delete Endpoint?"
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
            type="submit"
            form={formId}
            variant="destructive"
            disabled={!isConfirmationMatch}
            loading={isSubmitting}
            loadingText="Deleting..."
          >
            Delete Endpoint
          </Button>
        </>
      }
    >
      <form
        ref={formRef}
        id={formId}
        noValidate
        onSubmit={handleSubmit}
        className="space-y-4"
      >
        <div className="space-y-2 border border-error/40 bg-error/10 p-3 text-xs text-foreground">
          <p>
            Deleting{" "}
            <span className="font-mono font-semibold text-error">
              {endpoint?.name ?? "this endpoint"}
            </span>{" "}
            permanently deletes its associated:
          </p>
          <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">
            <li>Routes</li>
            <li>Conditional scenarios</li>
            <li>API keys</li>
            <li>CORS settings</li>
            <li>Request history</li>
          </ul>
          <p className="font-medium text-error">
            This action cannot be undone.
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

        <Input
          label={`Type ${endpoint?.name ?? "endpoint name"} to confirm deletion`}
          name="endpointDeleteConfirmation"
          required
          autoComplete="off"
          placeholder={endpoint?.name ?? ""}
          value={confirmationText}
          disabled={isSubmitting || !projectId || !endpoint}
          onChange={(event) => setConfirmationText(event.target.value)}
        />
      </form>
    </Dialog>
  );
}
