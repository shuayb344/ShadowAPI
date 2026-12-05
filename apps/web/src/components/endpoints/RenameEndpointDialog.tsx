"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { api, isApiError, type Endpoint } from "../../lib/api";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Input } from "../ui/Input";
import { validateEndpointName } from "./CreateEndpointDialog";

export interface RenameEndpointDialogProps {
  projectId: string | null;
  endpoint: Endpoint | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRenamed?: (endpoint: Endpoint) => void;
}

export function RenameEndpointDialog({
  projectId,
  endpoint,
  open,
  onOpenChange,
  onRenamed,
}: RenameEndpointDialogProps) {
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

  const [name, setName] = useState(endpoint?.name ?? "");
  const [fieldError, setFieldError] = useState<string | null>(null);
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
    setName(endpoint?.name ?? "");
    setFieldError(null);
    setApiError(null);

    if (open) {
      formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
    }
  }, [open, projectId, endpoint?.id]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!projectId || !endpoint || isSubmittingRef.current) {
      return;
    }

    const validationError = validateEndpointName(name);
    if (validationError) {
      setFieldError(validationError);
      return;
    }

    const targetProjectId = projectId;
    const targetEndpointId = endpoint.id;
    const requestId = ++requestIdRef.current;
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setFieldError(null);
    setApiError(null);

    try {
      const updated = await api.endpoints.update(
        targetProjectId,
        targetEndpointId,
        { name: name.trim() },
      );

      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeTargetRef.current.projectId === targetProjectId &&
        activeTargetRef.current.endpointId === targetEndpointId;

      if (!isCurrentRequest) {
        return;
      }

      onOpenChange(false);
      onRenamed?.(updated);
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
            : "Failed to rename endpoint. Please try again.",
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
      eyebrow="Endpoints"
      title="Rename Endpoint"
      description="Update the display name for this mock endpoint."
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
            variant="primary"
            disabled={!projectId || !endpoint}
            loading={isSubmitting}
            loadingText="Saving..."
          >
            Save Changes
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
        {apiError && (
          <div
            role="alert"
            className="border border-error/50 bg-error/10 px-3 py-2 text-xs text-error"
          >
            {apiError}
          </div>
        )}

        <Input
          label="Endpoint Name"
          name="endpointName"
          required
          placeholder="Enter endpoint name"
          value={name}
          error={fieldError ?? undefined}
          disabled={isSubmitting || !projectId || !endpoint}
          onChange={(event) => {
            setName(event.target.value);
            if (fieldError) {
              setFieldError(null);
            }
          }}
        />
      </form>
    </Dialog>
  );
}
