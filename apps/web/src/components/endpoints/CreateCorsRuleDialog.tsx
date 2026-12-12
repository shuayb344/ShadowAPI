"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { api, isApiError } from "../../lib/api";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Input } from "../ui/Input";

const MAX_CORS_RULES = 50;

/** Validates a CORS origin string. Returns error message or null. */
function validateOrigin(value: string): string | null {
  if (!value.trim()) {
    return "Origin is required";
  }

  const trimmed = value.trim();

  // Reject control characters
  if (/[\x00-\x1f\x7f]/.test(trimmed)) {
    return "Origin must not contain control characters";
  }

  // Reject backslashes
  if (trimmed.includes("\\")) {
    return "Origin must not contain backslashes";
  }

  // Reject userinfo
  if (trimmed.includes("@")) {
    return "Origin must not contain userinfo";
  }

  // Reject query strings and fragments
  if (trimmed.includes("?") || trimmed.includes("#")) {
    return "Origin must not contain query strings or fragments";
  }

  // Reject trailing slash
  if (trimmed.endsWith("/")) {
    return "Origin must not contain a trailing slash or path";
  }

  // Must be valid URL or "*"
  if (trimmed !== "*") {
    try {
      new URL(trimmed);
    } catch {
      return "Origin must be a valid URL or *";
    }
  }

  return null;
}

/** Dialog for creating a new CORS rule for an endpoint. */
export interface CreateCorsRuleDialogProps {
  projectId: string | null;
  endpointId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called only after the API confirms creation. */
  onCreated?: () => void;
}

/** Creates a CORS allow-origin rule for the active endpoint. */
export function CreateCorsRuleDialog({
  projectId,
  endpointId,
  open,
  onOpenChange,
  onCreated,
}: CreateCorsRuleDialogProps) {
  const formId = useId();
  const formRef = useRef<HTMLFormElement | null>(null);
  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);
  const requestIdRef = useRef(0);
  const activeTargetRef = useRef<{
    projectId: string | null;
    endpointId: string | null;
  }>({ projectId, endpointId });

  const [origin, setOrigin] = useState("");
  const [allowCredentials, setAllowCredentials] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [isAtCap, setIsAtCap] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useLayoutEffect(() => {
    activeTargetRef.current = { projectId, endpointId };
  }, [projectId, endpointId]);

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
    setFieldError(null);
    setApiError(null);
    setIsAtCap(false);

    if (open) {
      formRef.current?.querySelector<HTMLInputElement>("#corsOrigin")?.focus();
      return;
    }

    setOrigin("");
    setAllowCredentials(false);
  }, [open, projectId, endpointId]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!projectId || !endpointId || isSubmittingRef.current) {
      return;
    }

    const originError = validateOrigin(origin);
    if (originError) {
      setFieldError(originError);
      return;
    }

    // Check if at cap before submitting
    if (isAtCap) {
      setFieldError(
        `Maximum of ${MAX_CORS_RULES} CORS rules reached for this endpoint. Remove existing rules to add more.`,
      );
      return;
    }

    const targetProjectId = projectId;
    const targetEndpointId = endpointId;
    const requestId = ++requestIdRef.current;

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setFieldError(null);
    setApiError(null);

    try {
      const created = await api.cors.create(targetProjectId, targetEndpointId, {
        origin,
        allowCredentials,
      });

      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeTargetRef.current.projectId === targetProjectId &&
        activeTargetRef.current.endpointId === targetEndpointId;

      if (!isCurrentRequest) {
        return;
      }

      setOrigin("");
      setAllowCredentials(false);
      setIsAtCap(false);
      onCreated?.();
      onOpenChange(false);
    } catch (error) {
      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeTargetRef.current.projectId === targetProjectId &&
        activeTargetRef.current.endpointId === targetEndpointId;

      if (!isCurrentRequest) {
        return;
      }

      if (isApiError(error)) {
        // Handle duplicate origin
        if (error.status === 409 && error.message?.includes("already configured")) {
          setFieldError(
            "This origin is already configured for this endpoint.",
          );
        }
        // Handle at cap
        else if (
          error.status === 409 &&
          error.message?.includes("at most 50")
        ) {
          setIsAtCap(true);
          setFieldError(
            `Maximum of ${MAX_CORS_RULES} CORS rules reached. Remove existing rules to add more.`,
          );
        }
        // Handle other API errors
        else {
          setApiError(error.message ?? "Failed to create CORS rule.");
        }
      } else {
        setApiError("Failed to create CORS rule. Please try again.");
      }
    } finally {
      if (isMountedRef.current && requestIdRef.current === requestId) {
        isSubmittingRef.current = false;
        setIsSubmitting(false);
      }
    }
  }

  // When opening, auto-focus and reset state
  useEffect(() => {
    if (open) {
      const input = formRef.current?.querySelector<HTMLInputElement>("#corsOrigin");
      if (input) {
        input.focus();
        input.select();
      }
    }
  }, [open]);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      eyebrow="CORS"
      title="Add CORS Rule"
      description="Configure an allowed origin for cross-origin requests to this endpoint."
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
            disabled={!projectId || !endpointId || isSubmitting || isAtCap}
            loading={isSubmitting}
            loadingText="Adding..."
          >
            {isAtCap
              ? `Maximum reached (${MAX_CORS_RULES})`
              : "Add CORS Rule"}
          </Button>
        </>
      }>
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

        {fieldError && (
          <div
            role="alert"
            className="border border-warning/50 bg-warning/10 px-3 py-2 text-xs text-warning"
          >
            {fieldError}
          </div>
        )}

        <Input
          label="Allowed origin"
          name="corsOrigin"
          id="corsOrigin"
          required
          placeholder="https://example.com"
          value={origin}
          error={fieldError ?? undefined}
          disabled={isSubmitting || !projectId || !endpointId}
          onChange={(event) => {
            setOrigin(event.target.value);
            if (fieldError) {
              setFieldError(null);
            }
          }}
        />

        <label className="inline-flex items-center justify-start gap-2 cursor-pointer" htmlFor="corsAllowCredentials">
          <input
            type="checkbox"
            id="corsAllowCredentials"
            name="allowCredentials"
            checked={allowCredentials}
            disabled={isSubmitting || !projectId || !endpointId || origin === "*"}
            onChange={(event) => setAllowCredentials(event.target.checked)}
            className="h-4 w-4 rounded border border-current shrink-0"
          />
          <span className="text-sm text-foreground">
            Allow credentials
          </span>
        </label>

        <p className="text-xs text-muted-foreground mt-2">
          <strong>Note:</strong> Wildcard origin ("*") automatically disables
          credentials. Browsers enforce that "*" never allows credentials
          (RFC 6455).
        </p>
      </form>
    </Dialog>
  );
}