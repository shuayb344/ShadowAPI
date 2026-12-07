"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { isApiError, type Project } from "../../lib/api";
import { useProjectContext } from "../shell/ProjectProvider";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Input } from "../ui/Input";

export interface DeleteProjectDialogProps {
  project: Project | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted?: (projectId: string) => void;
}

export function DeleteProjectDialog({
  project,
  open,
  onOpenChange,
  onDeleted,
}: DeleteProjectDialogProps) {
  const { deleteProject } = useProjectContext();
  const formId = useId();
  const formRef = useRef<HTMLFormElement | null>(null);
  const isSubmittingRef = useRef(false);
  const activeProjectIdRef = useRef<string | null>(project?.id ?? null);

  const [confirmationText, setConfirmationText] = useState("");
  const [apiError, setApiError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    activeProjectIdRef.current = project?.id ?? null;
    setConfirmationText("");
    setApiError(null);

    if (open) {
      formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
    }
  }, [open, project?.id]);

  const isConfirmationMatch = Boolean(
    project && confirmationText === project.name,
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!project || !isConfirmationMatch || isSubmittingRef.current) {
      return;
    }

    const targetProjectId = project.id;
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setApiError(null);

    try {
      await deleteProject(targetProjectId);
      if (activeProjectIdRef.current === targetProjectId) {
        onOpenChange(false);
      }
      onDeleted?.(targetProjectId);
    } catch (error) {
      if (activeProjectIdRef.current === targetProjectId) {
        setApiError(
          isApiError(error)
            ? error.message
            : "Failed to delete project. Please try again.",
        );
      }
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      eyebrow="Danger Zone"
      title="Delete Project?"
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
            Delete Project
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
        <div className="min-w-0 break-words [overflow-wrap:anywhere] border border-error/40 bg-error/10 p-3 text-xs text-foreground">
          Deleting{" "}
          <span className="break-all font-mono font-semibold text-error">
            {project?.name ?? "this project"}
          </span>{" "}
          will permanently delete all associated endpoints, routes, conditional
          scenarios, API keys, CORS rules, usage records, and request history.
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
          label={`Type ${project?.name ?? "project name"} to confirm deletion`}
          name="projectDeleteConfirmation"
          required
          autoComplete="off"
          placeholder={project?.name ?? ""}
          value={confirmationText}
          disabled={isSubmitting || !project}
          onChange={(event) => setConfirmationText(event.target.value)}
        />
      </form>
    </Dialog>
  );
}
