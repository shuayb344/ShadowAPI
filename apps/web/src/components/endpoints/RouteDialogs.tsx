"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { api, isApiError, type Route, type RouteMethod } from "../../lib/api";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";

export const ROUTE_METHODS: readonly RouteMethod[] = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
];

const CONTROL_CHARACTERS_REGEX = /[\x00-\x1f\x7f]/;

export function validateRoutePath(value: string): string | null {
  if (!value.trim()) {
    return "Route path is required";
  }
  if (!value.startsWith("/")) {
    return "Route path must begin with '/'";
  }
  if (CONTROL_CHARACTERS_REGEX.test(value)) {
    return "Route path contains control characters";
  }
  return null;
}

export interface CreateRouteDialogProps {
  projectId: string | null;
  endpointId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (route: Route) => void;
}

export function CreateRouteDialog({
  projectId,
  endpointId,
  open,
  onOpenChange,
  onCreated,
}: CreateRouteDialogProps) {
  const formId = useId();
  const formRef = useRef<HTMLFormElement | null>(null);
  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);
  const requestIdRef = useRef(0);
  const activeTargetRef = useRef<{
    projectId: string | null;
    endpointId: string | null;
  }>({ projectId, endpointId });

  const [method, setMethod] = useState<RouteMethod>("GET");
  const [path, setPath] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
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
    setFieldError(null);
    setApiError(null);

    if (open) {
      formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
      return;
    }

    setMethod("GET");
    setPath("");
  }, [open, projectId, endpointId]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!projectId || !endpointId || isSubmittingRef.current) {
      return;
    }

    const validationError = validateRoutePath(path);
    if (validationError) {
      setFieldError(validationError);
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
      const created = await api.routes.create(
        targetProjectId,
        targetEndpointId,
        { method, path },
      );

      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeTargetRef.current.projectId === targetProjectId &&
        activeTargetRef.current.endpointId === targetEndpointId;

      if (!isCurrentRequest) {
        return;
      }

      setMethod("GET");
      setPath("");
      onOpenChange(false);
      onCreated?.(created);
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
            : "Failed to create route. Please try again.",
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
      eyebrow="Routes"
      title="Add Route"
      description="Create an HTTP route for this endpoint. A default 200 success scenario is created automatically."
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
            loadingText="Adding..."
          >
            Add Route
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

        <Select
          label="HTTP Method"
          name="routeMethod"
          value={method}
          disabled={isSubmitting || !projectId || !endpointId}
          onChange={(event) => setMethod(event.target.value as RouteMethod)}
        >
          {ROUTE_METHODS.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </Select>

        <Input
          label="Path"
          name="routePath"
          required
          placeholder="/users"
          description="Must begin with '/'. Query strings are stripped and slashes are normalized."
          value={path}
          error={fieldError ?? undefined}
          disabled={isSubmitting || !projectId || !endpointId}
          onChange={(event) => {
            setPath(event.target.value);
            if (fieldError) {
              setFieldError(null);
            }
          }}
        />
      </form>
    </Dialog>
  );
}

export interface EditRouteDialogProps {
  projectId: string | null;
  endpointId: string | null;
  route: Route | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdated?: (route: Route) => void;
}

export function EditRouteDialog({
  projectId,
  endpointId,
  route,
  open,
  onOpenChange,
  onUpdated,
}: EditRouteDialogProps) {
  const formId = useId();
  const formRef = useRef<HTMLFormElement | null>(null);
  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);
  const requestIdRef = useRef(0);
  const activeTargetRef = useRef<{
    projectId: string | null;
    endpointId: string | null;
    routeId: string | null;
  }>({
    projectId,
    endpointId,
    routeId: route?.id ?? null,
  });

  const [method, setMethod] = useState<RouteMethod>(route?.method ?? "GET");
  const [path, setPath] = useState(route?.path ?? "");
  const [isEnabled, setIsEnabled] = useState<boolean>(route?.isEnabled ?? true);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useLayoutEffect(() => {
    activeTargetRef.current = {
      projectId,
      endpointId,
      routeId: route?.id ?? null,
    };
  }, [projectId, endpointId, route?.id]);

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
    setMethod(route?.method ?? "GET");
    setPath(route?.path ?? "");
    setIsEnabled(route?.isEnabled ?? true);
    setFieldError(null);
    setApiError(null);

    if (open) {
      formRef.current?.querySelector<HTMLInputElement>("input")?.focus();
    }
  }, [open, projectId, endpointId, route?.id]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!projectId || !endpointId || !route || isSubmittingRef.current) {
      return;
    }

    const validationError = validateRoutePath(path);
    if (validationError) {
      setFieldError(validationError);
      return;
    }

    const targetProjectId = projectId;
    const targetEndpointId = endpointId;
    const targetRouteId = route.id;
    const requestId = ++requestIdRef.current;

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setFieldError(null);
    setApiError(null);

    try {
      const updated = await api.routes.update(
        targetProjectId,
        targetEndpointId,
        targetRouteId,
        { method, path, isEnabled },
      );

      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeTargetRef.current.projectId === targetProjectId &&
        activeTargetRef.current.endpointId === targetEndpointId &&
        activeTargetRef.current.routeId === targetRouteId;

      if (!isCurrentRequest) {
        return;
      }

      onOpenChange(false);
      onUpdated?.(updated);
    } catch (error) {
      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeTargetRef.current.projectId === targetProjectId &&
        activeTargetRef.current.endpointId === targetEndpointId &&
        activeTargetRef.current.routeId === targetRouteId;

      if (isCurrentRequest) {
        setApiError(
          isApiError(error)
            ? error.message
            : "Failed to update route. Please try again.",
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
      eyebrow="Routes"
      title="Edit Route"
      description="Update the HTTP method, normalized path, or availability of this route."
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
            disabled={!projectId || !endpointId || !route}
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

        <Select
          label="HTTP Method"
          name="routeMethod"
          value={method}
          disabled={isSubmitting || !projectId || !endpointId || !route}
          onChange={(event) => setMethod(event.target.value as RouteMethod)}
        >
          {ROUTE_METHODS.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </Select>

        <Input
          label="Path"
          name="routePath"
          required
          placeholder="/users"
          value={path}
          error={fieldError ?? undefined}
          disabled={isSubmitting || !projectId || !endpointId || !route}
          onChange={(event) => {
            setPath(event.target.value);
            if (fieldError) {
              setFieldError(null);
            }
          }}
        />

        <Select
          label="Status"
          name="routeStatus"
          value={isEnabled ? "enabled" : "disabled"}
          disabled={isSubmitting || !projectId || !endpointId || !route}
          onChange={(event) => setIsEnabled(event.target.value === "enabled")}
        >
          <option value="enabled">Enabled</option>
          <option value="disabled">Disabled</option>
        </Select>
      </form>
    </Dialog>
  );
}

export interface DeleteRouteDialogProps {
  projectId: string | null;
  endpointId: string | null;
  route: Route | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted?: (routeId: string) => void;
}

export function DeleteRouteDialog({
  projectId,
  endpointId,
  route,
  open,
  onOpenChange,
  onDeleted,
}: DeleteRouteDialogProps) {
  const isMountedRef = useRef(true);
  const isSubmittingRef = useRef(false);
  const requestIdRef = useRef(0);
  const activeTargetRef = useRef<{
    projectId: string | null;
    endpointId: string | null;
    routeId: string | null;
  }>({
    projectId,
    endpointId,
    routeId: route?.id ?? null,
  });

  const [apiError, setApiError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useLayoutEffect(() => {
    activeTargetRef.current = {
      projectId,
      endpointId,
      routeId: route?.id ?? null,
    };
  }, [projectId, endpointId, route?.id]);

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
  }, [open, projectId, endpointId, route?.id]);

  async function handleConfirmDelete() {
    if (!projectId || !endpointId || !route || isSubmittingRef.current) {
      return;
    }

    const targetProjectId = projectId;
    const targetEndpointId = endpointId;
    const targetRouteId = route.id;
    const requestId = ++requestIdRef.current;

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setApiError(null);

    try {
      await api.routes.delete(
        targetProjectId,
        targetEndpointId,
        targetRouteId,
      );

      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeTargetRef.current.projectId === targetProjectId &&
        activeTargetRef.current.endpointId === targetEndpointId &&
        activeTargetRef.current.routeId === targetRouteId;

      if (!isCurrentRequest) {
        return;
      }

      onOpenChange(false);
      onDeleted?.(targetRouteId);
    } catch (error) {
      const isCurrentRequest =
        isMountedRef.current &&
        requestIdRef.current === requestId &&
        activeTargetRef.current.projectId === targetProjectId &&
        activeTargetRef.current.endpointId === targetEndpointId &&
        activeTargetRef.current.routeId === targetRouteId;

      if (isCurrentRequest) {
        setApiError(
          isApiError(error)
            ? error.message
            : "Failed to delete route. Please try again.",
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
      title="Delete Route?"
      description="This action permanently removes the route configuration."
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
            disabled={!projectId || !endpointId || !route}
            loading={isSubmitting}
            loadingText="Deleting..."
            onClick={() => void handleConfirmDelete()}
          >
            Delete Route
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-2 border border-error/40 bg-error/10 p-3 text-xs text-foreground">
          <p>
            You are about to delete{" "}
            <code className="font-mono font-semibold text-error">
              {route ? `${route.method} ${route.path}` : "this route"}
            </code>
            .
          </p>
          <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
            <li>The route and its scenarios will be deleted.</li>
            <li>
              Historical request records remain, but their route reference
              becomes unavailable.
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
