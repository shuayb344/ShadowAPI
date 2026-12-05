"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { api, isApiError, type Endpoint } from "../../lib/api";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Input } from "../ui/Input";

export const ENDPOINT_NAME_MIN_LENGTH = 3;
export const ENDPOINT_NAME_MAX_LENGTH = 50;

export function validateEndpointName(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return "Endpoint name is required";
  }
  if (trimmed.length < ENDPOINT_NAME_MIN_LENGTH) {
    return `Endpoint name must be at least ${ENDPOINT_NAME_MIN_LENGTH} characters`;
  }
  if (trimmed.length > ENDPOINT_NAME_MAX_LENGTH) {
    return `Endpoint name must be at most ${ENDPOINT_NAME_MAX_LENGTH} characters`;
  }
  return null;
}

export interface CreateEndpointDialogProps {
  projectId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (endpoint: Endpoint) => void;
}

export function CreateEndpointDialog({
  projectId,
  open,
  onOpenChange,
  onCreated,
}: CreateEndpointDialogProps) {
  const formId = useId();
  const formRef = useRef<HTMLFormElement | null>(null);
  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);
  const requestIdRef = useRef(0);
  const activeProjectIdRef = useRef<string | null>(projectId);

  const [name, setName] = useState("");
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
    activeProjectIdRef.current = projectId;
    requestIdRef.current += 1;
    isSubmittingRef.current = false;
    setIsSubmitting(false);
    setFieldError(null);
    setApiError(null);

    if (open) {
      formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
      return;
    }

    setName("");
  }, [open, projectId]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!projectId || isSubmittingRef.current) {
      return;
    }

    const validationError = validateEndpointName(name);
    if (validationError) {
      setFieldError(validationError);
      return;
    }

    const targetProjectId = projectId;
    const requestId = ++requestIdRef.current;
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setFieldError(null);
    setApiError(null);

    try {
      const created = await api.endpoints.create(targetProjectId, {
        name: name.trim(),
      });

      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeProjectIdRef.current === targetProjectId;

      if (!isCurrentRequest) {
        return;
      }

      setName("");
      onOpenChange(false);
      onCreated?.(created);
    } catch (error) {
      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeProjectIdRef.current === targetProjectId;

      if (isCurrentRequest) {
        setApiError(
          isApiError(error)
            ? error.message
            : "Failed to create endpoint. Please try again.",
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
      title="Create Endpoint"
      description="Create a mock endpoint within the active project."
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
            disabled={!projectId}
            loading={isSubmitting}
            loadingText="Creating..."
          >
            Create Endpoint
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
          placeholder="e.g., Payments API"
          value={name}
          error={fieldError ?? undefined}
          disabled={isSubmitting || !projectId}
          onChange={(event) => {
            setName(event.target.value);
            if (fieldError) {
              setFieldError(null);
            }
          }}
        />

        <div className="border border-border bg-surface p-3 text-xs text-muted-foreground">
          <p className="font-mono text-[11px] uppercase tracking-wider text-primary">
            Auto-Generated on Creation
          </p>
          <p className="mt-1">
            A unique public identifier (<code className="text-foreground">ep_...</code>)
            will be generated automatically for <code className="text-foreground">/mock/:publicId</code> routing.
          </p>
        </div>
      </form>
    </Dialog>
  );
}
