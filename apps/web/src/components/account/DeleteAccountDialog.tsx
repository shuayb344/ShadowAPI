"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { api, isApiError } from "../../lib/api";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Input } from "../ui/Input";

export type DeleteAccountOutcome = "deleted" | "stale";

export interface DeleteAccountDialogProps {
  email: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAccountDeleted?: () => void;
  onSessionStale?: () => void;
}

export function DeleteAccountDialog({
  email,
  open,
  onOpenChange,
  onAccountDeleted,
  onSessionStale,
}: DeleteAccountDialogProps) {
  const formId = useId();
  const formRef = useRef<HTMLFormElement | null>(null);
  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);
  const requestIdRef = useRef(0);
  const activeEmailRef = useRef<string | null>(email);

  const [confirmationText, setConfirmationText] = useState("");
  const [apiError, setApiError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    activeEmailRef.current = email;
    requestIdRef.current += 1;
    isSubmittingRef.current = false;
    setIsSubmitting(false);
    setConfirmationText("");
    setApiError(null);

    if (open && email) {
      formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
    }
  }, [open, email]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const isConfirmationMatch = Boolean(
    email && confirmationText === email,
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!email || !isConfirmationMatch || isSubmittingRef.current) {
      return;
    }

    const targetEmail = email;
    const requestId = ++requestIdRef.current;
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setApiError(null);

    try {
      await api.account.delete();

      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeEmailRef.current === targetEmail;

      if (!isCurrentRequest) {
        return;
      }

      onOpenChange(false);
      onAccountDeleted?.();
    } catch (error) {
      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeEmailRef.current === targetEmail;

      if (!isCurrentRequest) {
        return;
      }

      if (isApiError(error) && (error.status === 401 || error.status === 404)) {
        onOpenChange(false);
        onSessionStale?.();
        return;
      }

      setApiError(
        isApiError(error)
          ? error.message
          : "Failed to delete account. Please try again.",
      );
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
      title="Delete Account?"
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
            Delete Account
          </Button>
        </>
      }
    >
      <form
        ref={formRef}
        id={formId}
        noValidate
        onSubmit={handleSubmit}
        className="min-w-0 space-y-4"
      >
        <div className="min-w-0 space-y-2 border border-error/40 bg-error/10 p-3 text-xs text-foreground [overflow-wrap:anywhere]">
          <p>
            Deleting{" "}
            <span className="font-mono font-semibold text-error">
              {email ?? "this account"}
            </span>{" "}
            will permanently delete this account and all associated projects
            and resources, including:
          </p>
          <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">
            <li>Projects and endpoints</li>
            <li>Routes and conditional scenarios</li>
            <li>API keys and CORS rules</li>
            <li>Usage records and request history</li>
          </ul>
          <p className="font-medium text-error">
            This action cannot be undone.
          </p>
        </div>

        {apiError && (
          <div
            role="alert"
            className="min-w-0 break-words border border-error/50 bg-error/10 px-3 py-2 text-xs text-error"
          >
            {apiError}
          </div>
        )}

        <Input
          label={`Type ${email ?? "your account email"} to confirm deletion`}
          name="accountDeleteConfirmation"
          type="text"
          autoComplete="email"
          required
          placeholder={email ?? ""}
          value={confirmationText}
          disabled={isSubmitting || !email}
          onChange={(event) => setConfirmationText(event.target.value)}
        />
      </form>
    </Dialog>
  );
}
