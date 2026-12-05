"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { isApiError, type Project } from "../../lib/api";
import { useProjectContext } from "../shell/ProjectProvider";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Input } from "../ui/Input";
import { validateProjectName } from "./CreateProjectDialog";

export interface RenameProjectDialogProps {
  project: Project | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRenamed?: (project: Project) => void;
}

export function RenameProjectDialog({
  project,
  open,
  onOpenChange,
  onRenamed,
}: RenameProjectDialogProps) {
  const { renameProject } = useProjectContext();
  const formId = useId();
  const formRef = useRef<HTMLFormElement | null>(null);
  const isSubmittingRef = useRef(false);
  const activeProjectIdRef = useRef<string | null>(project?.id ?? null);

  const [name, setName] = useState(project?.name ?? "");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    activeProjectIdRef.current = project?.id ?? null;
    setName(project?.name ?? "");
    setFieldError(null);
    setApiError(null);

    if (open) {
      formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
    }
  }, [open, project?.id, project?.name]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!project || isSubmittingRef.current) {
      return;
    }

    const validationError = validateProjectName(name);
    if (validationError) {
      setFieldError(validationError);
      return;
    }

    const targetProjectId = project.id;
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setFieldError(null);
    setApiError(null);

    try {
      const updated = await renameProject(targetProjectId, { name });
      if (activeProjectIdRef.current === targetProjectId) {
        onOpenChange(false);
      }
      onRenamed?.(updated);
    } catch (error) {
      if (activeProjectIdRef.current === targetProjectId) {
        setApiError(
          isApiError(error)
            ? error.message
            : "Failed to rename project. Please try again.",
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
      eyebrow="Projects"
      title="Rename Project"
      description="Update the display name for this project workspace."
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
            disabled={!project}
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
          label="Project Name"
          name="projectName"
          required
          placeholder="Enter project name"
          value={name}
          error={fieldError ?? undefined}
          disabled={isSubmitting || !project}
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
