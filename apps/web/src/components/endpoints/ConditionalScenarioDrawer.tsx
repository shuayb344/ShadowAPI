"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";

import type { Route, Scenario } from "../../lib/api";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { Drawer } from "../ui/Drawer";
import { ConditionalScenarioForm } from "./ConditionalScenarioForm";

export interface ConditionalScenarioDrawerProps {
  mode: "create" | "edit";
  projectId: string | null;
  endpointId: string | null;
  routeId: string | null;
  route?: Route | null;
  scenario?: Scenario | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (scenario: Scenario) => void;
  onUpdated?: (scenario: Scenario) => void;
}

export function ConditionalScenarioDrawer({
  mode,
  projectId,
  endpointId,
  routeId,
  route = null,
  scenario = null,
  open,
  onOpenChange,
  onCreated,
  onUpdated,
}: ConditionalScenarioDrawerProps) {
  const formId = useId();
  const discardAlertRef = useRef<HTMLDivElement | null>(null);

  const [isDirty, setIsDirty] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);

  const scenarioId = mode === "edit" ? (scenario?.id ?? null) : null;

  useEffect(() => {
    setDiscardConfirmOpen(false);
    if (!open) {
      setIsDirty(false);
      setIsSubmitting(false);
    }
  }, [open, mode, projectId, endpointId, routeId, scenarioId]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const frameId = window.requestAnimationFrame(() => {
      const formElement = document.getElementById(formId);
      const nameInput = formElement?.querySelector<HTMLInputElement>(
        'input[name="scenarioName"]',
      );
      nameInput?.focus();
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [open, formId, mode, scenarioId]);

  useEffect(() => {
    if (discardConfirmOpen) {
      discardAlertRef.current?.querySelector("button")?.focus();
    }
  }, [discardConfirmOpen]);

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (nextOpen) {
        onOpenChange(true);
        return;
      }

      if (isSubmitting) {
        return;
      }

      if (isDirty) {
        setDiscardConfirmOpen(true);
        return;
      }

      setDiscardConfirmOpen(false);
      onOpenChange(false);
    },
    [isDirty, isSubmitting, onOpenChange],
  );

  function handleConfirmDiscard() {
    setDiscardConfirmOpen(false);
    setIsDirty(false);
    onOpenChange(false);
  }

  function handleCreated(created: Scenario) {
    setDiscardConfirmOpen(false);
    setIsDirty(false);
    onOpenChange(false);
    onCreated?.(created);
  }

  function handleUpdated(updated: Scenario) {
    setDiscardConfirmOpen(false);
    setIsDirty(false);
    onOpenChange(false);
    onUpdated?.(updated);
  }

  const isTargetReady = Boolean(
    projectId && endpointId && routeId && (mode === "create" || scenario),
  );

  const routeContext = route ? `${route.method} ${route.path}` : null;
  const title =
    mode === "create"
      ? "Create Conditional Scenario"
      : scenario
        ? `Edit ${scenario.name}`
        : "Edit Conditional Scenario";
  const description =
    mode === "create"
      ? routeContext
        ? `Configure matching conditions and response behavior for ${routeContext}.`
        : "Configure matching conditions and response behavior."
      : routeContext
        ? `Update priority, matching conditions, and response settings for ${routeContext}.`
        : "Update priority, matching conditions, and response settings.";

  return (
    <Drawer
      open={open}
      onOpenChange={handleOpenChange}
      size="xl"
      eyebrow="Conditional Scenario"
      title={title}
      description={description}
      closeOnEscape={!isSubmitting}
      closeOnBackdropClick={!isSubmitting}
      hideCloseButton={isSubmitting}
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
            className="h-10 sm:h-9"
            disabled={isSubmitting}
            onClick={() => handleOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            className="h-10 sm:h-9"
            disabled={!isTargetReady}
            loading={isSubmitting}
            loadingText={mode === "create" ? "Creating..." : "Saving..."}
          >
            {mode === "create" ? "Create Scenario" : "Save Changes"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {discardConfirmOpen && (
          <div ref={discardAlertRef}>
            <Alert
              variant="warning"
              title="Unsaved changes"
              className="px-3 py-2.5 text-xs"
            >
              <div className="space-y-2.5">
                <p>
                  You have unsaved changes. Are you sure you want to discard
                  them?
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="h-9 sm:h-8"
                    onClick={() => setDiscardConfirmOpen(false)}
                  >
                    Keep Editing
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    className="h-9 sm:h-8"
                    onClick={handleConfirmDiscard}
                  >
                    Discard Changes
                  </Button>
                </div>
              </div>
            </Alert>
          </div>
        )}

        <ConditionalScenarioForm
          mode={mode}
          projectId={projectId}
          endpointId={endpointId}
          routeId={routeId}
          scenario={scenario}
          active={open}
          formId={formId}
          hideActions
          onDirtyChange={(dirty) => {
            setIsDirty(dirty);
            if (!dirty && discardConfirmOpen) {
              setDiscardConfirmOpen(false);
            }
          }}
          onSubmittingChange={setIsSubmitting}
          onCreated={handleCreated}
          onUpdated={handleUpdated}
        />
      </div>
    </Drawer>
  );
}
