"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { isApiError, type Project } from "../../lib/api";
import { useProjectContext } from "../shell/ProjectProvider";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Input } from "../ui/Input";

export const PROJECT_NAME_MAX_LENGTH = 100;

export function validateProjectName(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return "Project name is required";
  }
  if (trimmed.length > PROJECT_NAME_MAX_LENGTH) {
    return `Project name must be at most ${PROJECT_NAME_MAX_LENGTH} characters`;
  }
  return null;
}

export interface CreateProjectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (project: Project) => void;
}

export function CreateProjectDialog({
  open,
  onOpenChange,
  onCreated,
}: CreateProjectDialogProps) {
  const { createProject } = useProjectContext();
  const formId = useId();
  const formRef = useRef<HTMLFormElement | null>(null);
  const isSubmittingRef = useRef(false);

  const [name, setName] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
      return;
    }

    setName("");
    setFieldError(null);
    setApiError(null);
  }, [open]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmittingRef.current) {
      return;
    }

    const validationError = validateProjectName(name);
    if (validationError) {
      setFieldError(validationError);
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setFieldError(null);
    setApiError(null);

    try {
      const created = await createProject({ name });
      setName("");
      onOpenChange(false);
      onCreated?.(created);
    } catch (error) {
      setApiError(
        isApiError(error)
          ? error.message
          : "Failed to create project. Please try again.",
      );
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
      title="Create Project"
      description="Create a new project workspace to organize endpoints, routes, and mock history."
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
            loading={isSubmitting}
            loadingText="Creating..."
          >
            Create Project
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
          placeholder="e.g., Billing Sandbox"
          value={name}
          error={fieldError ?? undefined}
          disabled={isSubmitting}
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
