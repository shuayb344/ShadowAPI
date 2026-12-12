"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import {
  api,
  isApiError,
  type ApiKey,
  type CreatedApiKey,
} from "../../lib/api";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Input } from "../ui/Input";

const API_KEY_NAME_MAX_LENGTH = 100;

export function validateApiKeyName(value: string): string | null {
  if (!value.trim()) {
    return "API key name is required";
  }
  if (value.trim().length > API_KEY_NAME_MAX_LENGTH) {
    return `API key name cannot exceed ${API_KEY_NAME_MAX_LENGTH} characters`;
  }
  return null;
}

export function validateApiKeyExpiration(value: string): string | null {
  if (!value) {
    return null;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "Expiration date is invalid";
  }
  if (parsed.getTime() <= Date.now()) {
    return "Expiration date must be in the future";
  }
  return null;
}

function isApiKeyTarget(
  activeTarget: { projectId: string | null; endpointId: string | null },
  projectId: string,
  endpointId: string,
): boolean {
  return (
    activeTarget.projectId === projectId &&
    activeTarget.endpointId === endpointId
  );
}

export interface CreateApiKeyDialogProps {
  projectId: string | null;
  endpointId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (apiKey: CreatedApiKey) => void;
}

/**
 * Creates an API key for the active endpoint. On success the parent receives
 * the one-time raw key and shows it in the secret disclosure dialog.
 */
export function CreateApiKeyDialog({
  projectId,
  endpointId,
  open,
  onOpenChange,
  onCreated,
}: CreateApiKeyDialogProps) {
  const formId = useId();
  const formRef = useRef<HTMLFormElement | null>(null);
  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);
  const requestIdRef = useRef(0);
  const activeTargetRef = useRef<{
    projectId: string | null;
    endpointId: string | null;
  }>({ projectId, endpointId });

  const [name, setName] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    expiresAt?: string;
  }>({});
  const [apiError, setApiError] = useState<string | null>(null);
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
    setFieldErrors({});
    setApiError(null);

    if (open) {
      formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
      return;
    }

    setName("");
    setExpiresAt("");
  }, [open, projectId, endpointId]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!projectId || !endpointId || isSubmittingRef.current) {
      return;
    }

    const nameError = validateApiKeyName(name);
    const expirationError = validateApiKeyExpiration(expiresAt);

    if (nameError || expirationError) {
      setFieldErrors({
        name: nameError ?? undefined,
        expiresAt: expirationError ?? undefined,
      });
      return;
    }

    const targetProjectId = projectId;
    const targetEndpointId = endpointId;
    const requestId = ++requestIdRef.current;

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setFieldErrors({});
    setApiError(null);

    try {
      const created = await api.apiKeys.create(
        targetProjectId,
        targetEndpointId,
        {
          name: name.trim(),
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
        },
      );

      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        isApiKeyTarget(
          activeTargetRef.current,
          targetProjectId,
          targetEndpointId,
        );

      if (!isCurrentRequest) {
        return;
      }

      setName("");
      setExpiresAt("");
      onOpenChange(false);
      onCreated?.(created);
    } catch (error) {
      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        isApiKeyTarget(
          activeTargetRef.current,
          targetProjectId,
          targetEndpointId,
        );

      if (!isCurrentRequest) {
        return;
      }

      if (isApiError(error)) {
        setApiError(
          error.status === 409
            ? `${error.message}. Delete unused API keys before you create another one.`
            : error.message,
        );
      } else {
        setApiError("Failed to create API key. Please try again.");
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
      eyebrow="API Keys"
      title="Create API Key"
      description="Callers send this key with mock requests to this endpoint. The key is shown only once after creation."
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
            disabled={!projectId || !endpointId}
            loading={isSubmitting}
            loadingText="Creating..."
          >
            Create Key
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
          label="Key Name"
          name="apiKeyName"
          required
          autoComplete="off"
          placeholder="CI Key"
          description={`Use a name that identifies where this key is used. Maximum ${API_KEY_NAME_MAX_LENGTH} characters.`}
          value={name}
          error={fieldErrors.name}
          disabled={isSubmitting || !projectId || !endpointId}
          onChange={(event) => {
            setName(event.target.value);
            if (fieldErrors.name) {
              setFieldErrors((prev) => ({ ...prev, name: undefined }));
            }
          }}
        />

        <Input
          label="Expiration Date (optional)"
          name="apiKeyExpiresAt"
          type="datetime-local"
          description="Leave empty for a key that does not expire. Expiration must be in the future."
          value={expiresAt}
          error={fieldErrors.expiresAt}
          disabled={isSubmitting || !projectId || !endpointId}
          onChange={(event) => {
            setExpiresAt(event.target.value);
            if (fieldErrors.expiresAt) {
              setFieldErrors((prev) => ({ ...prev, expiresAt: undefined }));
            }
          }}
        />
      </form>
    </Dialog>
  );
}

export interface ApiKeySecretDialogProps {
  apiKey: CreatedApiKey | null;
  onClose: () => void;
}

/**
 * Shows the raw API key exactly once. The key exists only in the parent's
 * memory and is removed when this dialog closes.
 */
export function ApiKeySecretDialog({
  apiKey,
  onClose,
}: ApiKeySecretDialogProps) {
  const isMountedRef = useRef(true);
  const [copyStatus, setCopyStatus] = useState<
    "idle" | "copied" | "failed"
  >("idle");

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setCopyStatus("idle");
  }, [apiKey?.id, apiKey?.key]);

  async function handleCopy() {
    if (!apiKey) {
      return;
    }

    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard is not available");
      }
      await navigator.clipboard.writeText(apiKey.key);

      if (isMountedRef.current) {
        setCopyStatus("copied");
      }
    } catch {
      if (isMountedRef.current) {
        setCopyStatus("failed");
      }
    }
  }

  if (!apiKey) {
    return null;
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      eyebrow="API Keys"
      title="API Key Created"
      description="Copy this key now. You cannot see it again after you close this dialog."
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground">
          <p className="font-medium text-warning">
            This secret is shown only once.
          </p>
          <p className="mt-1 text-muted-foreground">
            ShadowAPI stores only a hash. You cannot retrieve this key later.
            Store it in a safe place before you close this dialog.
          </p>
        </div>

        <div className="space-y-1">
          <p className="text-sm font-medium text-foreground">
            {apiKey.name}
          </p>
          <p className="font-mono text-xs text-muted-foreground">
            Prefix: {apiKey.keyPrefix}
          </p>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            API Key
          </p>
          <code
            data-testid="api-key-secret"
            className="block break-all border border-border-strong bg-surface p-3 font-mono text-xs text-foreground"
          >
            {apiKey.key}
          </code>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" size="sm" onClick={() => void handleCopy()}>
            Copy API Key
          </Button>
          {copyStatus === "copied" && (
            <p role="status" className="text-xs text-success">
              Copied
            </p>
          )}
          {copyStatus === "failed" && (
            <p role="alert" className="text-xs text-error">
              Copy failed. Select the key and copy it manually.
            </p>
          )}
        </div>
      </div>
    </Dialog>
  );
}

export interface RevokeApiKeyDialogProps {
  projectId: string | null;
  endpointId: string | null;
  apiKey: ApiKey | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRevoked?: (apiKey: ApiKey) => void;
}

/**
 * Confirms revocation. Revocation is irreversible and keeps the key record as
 * a protective record for the endpoint.
 */
export function RevokeApiKeyDialog({
  projectId,
  endpointId,
  apiKey,
  open,
  onOpenChange,
  onRevoked,
}: RevokeApiKeyDialogProps) {
  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);
  const requestIdRef = useRef(0);
  const activeTargetRef = useRef<{
    projectId: string | null;
    endpointId: string | null;
    apiKeyId: string | null;
  }>({
    projectId,
    endpointId,
    apiKeyId: apiKey?.id ?? null,
  });

  const [apiError, setApiError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useLayoutEffect(() => {
    activeTargetRef.current = {
      projectId,
      endpointId,
      apiKeyId: apiKey?.id ?? null,
    };
  }, [projectId, endpointId, apiKey?.id]);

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
  }, [open, projectId, endpointId, apiKey?.id]);

  async function handleConfirmRevoke() {
    if (!projectId || !endpointId || !apiKey || isSubmittingRef.current) {
      return;
    }

    const targetProjectId = projectId;
    const targetEndpointId = endpointId;
    const targetApiKeyId = apiKey.id;
    const requestId = ++requestIdRef.current;

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setApiError(null);

    try {
      const revoked = await api.apiKeys.revoke(
        targetProjectId,
        targetEndpointId,
        targetApiKeyId,
      );

      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeTargetRef.current.apiKeyId === targetApiKeyId &&
        isApiKeyTarget(
          activeTargetRef.current,
          targetProjectId,
          targetEndpointId,
        );

      if (!isCurrentRequest) {
        return;
      }

      onOpenChange(false);
      onRevoked?.(revoked);
    } catch (error) {
      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeTargetRef.current.apiKeyId === targetApiKeyId &&
        isApiKeyTarget(
          activeTargetRef.current,
          targetProjectId,
          targetEndpointId,
        );

      if (isCurrentRequest) {
        setApiError(
          isApiError(error)
            ? error.message
            : "Failed to revoke API key. Please try again.",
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
      eyebrow="API Keys"
      title="Revoke API Key?"
      description="Revocation is permanent and cannot be undone."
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
            disabled={!projectId || !endpointId || !apiKey}
            loading={isSubmitting}
            loadingText="Revoking..."
            onClick={() => void handleConfirmRevoke()}
          >
            Revoke Key
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-2 border border-error/40 bg-error/10 p-3 text-xs text-foreground">
          <p>
            You are about to revoke{" "}
            <span className="font-mono font-semibold text-error">
              {apiKey?.name ?? "this API key"}
            </span>
            .
          </p>
          <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
            <li>Requests that use this key stop working immediately.</li>
            <li>This action cannot be undone.</li>
            <li>
              The key record stays as a revoked record. It still counts toward
              the key limit.
            </li>
            <li>
              Other active, unexpired keys for this endpoint continue to work.
              If this key is the last active key, the endpoint still requires a
              key.
            </li>
          </ul>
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

export interface DeleteApiKeyDialogProps {
  projectId: string | null;
  endpointId: string | null;
  apiKey: ApiKey | null;
  isOnlyKey: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted?: (apiKeyId: string) => void;
}

/**
 * Confirms permanent deletion of a key record. Deleting the final record makes
 * the endpoint public, so that consequence is stated explicitly.
 */
export function DeleteApiKeyDialog({
  projectId,
  endpointId,
  apiKey,
  isOnlyKey,
  open,
  onOpenChange,
  onDeleted,
}: DeleteApiKeyDialogProps) {
  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);
  const requestIdRef = useRef(0);
  const activeTargetRef = useRef<{
    projectId: string | null;
    endpointId: string | null;
    apiKeyId: string | null;
  }>({
    projectId,
    endpointId,
    apiKeyId: apiKey?.id ?? null,
  });

  const [apiError, setApiError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useLayoutEffect(() => {
    activeTargetRef.current = {
      projectId,
      endpointId,
      apiKeyId: apiKey?.id ?? null,
    };
  }, [projectId, endpointId, apiKey?.id]);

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
  }, [open, projectId, endpointId, apiKey?.id]);

  async function handleConfirmDelete() {
    if (!projectId || !endpointId || !apiKey || isSubmittingRef.current) {
      return;
    }

    const targetProjectId = projectId;
    const targetEndpointId = endpointId;
    const targetApiKeyId = apiKey.id;
    const requestId = ++requestIdRef.current;

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setApiError(null);

    try {
      await api.apiKeys.delete(
        targetProjectId,
        targetEndpointId,
        targetApiKeyId,
      );

      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeTargetRef.current.apiKeyId === targetApiKeyId &&
        isApiKeyTarget(
          activeTargetRef.current,
          targetProjectId,
          targetEndpointId,
        );

      if (!isCurrentRequest) {
        return;
      }

      onOpenChange(false);
      onDeleted?.(targetApiKeyId);
    } catch (error) {
      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeTargetRef.current.apiKeyId === targetApiKeyId &&
        isApiKeyTarget(
          activeTargetRef.current,
          targetProjectId,
          targetEndpointId,
        );

      if (isCurrentRequest) {
        setApiError(
          isApiError(error)
            ? error.message
            : "Failed to delete API key. Please try again.",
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
      title="Delete API Key?"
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
            disabled={!projectId || !endpointId || !apiKey}
            loading={isSubmitting}
            loadingText="Deleting..."
            onClick={() => void handleConfirmDelete()}
          >
            Delete Key
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-2 border border-error/40 bg-error/10 p-3 text-xs text-foreground">
          <p>
            You are about to delete{" "}
            <span className="font-mono font-semibold text-error">
              {apiKey?.name ?? "this API key"}
            </span>
            .
          </p>
          <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
            <li>The key record is removed permanently.</li>
            <li>Requests that use this key stop working immediately.</li>
            <li>
              {isOnlyKey
                ? "If this remains the last API key record when deletion completes, the endpoint becomes public and mock requests do not need a key."
                : "Other API key records still protect this endpoint."}
            </li>
          </ul>
          {isOnlyKey && (
            <p className="font-medium text-error">
              The endpoint becomes public if this stays the last API key
              record. This action cannot be undone.
            </p>
          )}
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
