// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { api, ApiError } from "../../../lib/api";
import { CreateEndpointDialog } from "../CreateEndpointDialog";
import { DeleteEndpointDialog } from "../DeleteEndpointDialog";
import { RenameEndpointDialog } from "../RenameEndpointDialog";

vi.mock("../../../lib/api", async () => {
  const actual = await vi.importActual<typeof import("../../../lib/api")>(
    "../../../lib/api",
  );
  return {
    ...actual,
    api: {
      ...actual.api,
      endpoints: {
        ...actual.api.endpoints,
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
    },
  };
});

const PROJECT_ID = "proj-1";

const ENDPOINT_ONE = {
  id: "ep-1",
  projectId: PROJECT_ID,
  name: "Checkout API",
  publicId: "ep_9xK2mP4q",
  isEnabled: true,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

const ENDPOINT_TWO = {
  id: "ep-2",
  projectId: PROJECT_ID,
  name: "Billing API",
  publicId: "ep_4vN8wR1t",
  isEnabled: true,
  createdAt: "2026-12-02T00:00:00.000Z",
  updatedAt: "2026-12-02T00:00:00.000Z",
};

describe("Endpoint management dialogs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  describe("CreateEndpointDialog", () => {
    it("renders accessible dialog, auto-generated publicId info, and focuses input", () => {
      render(
        <CreateEndpointDialog
          projectId={PROJECT_ID}
          open={true}
          onOpenChange={vi.fn()}
        />,
      );

      expect(
        screen.getByRole("dialog", { name: "Create Endpoint" }),
      ).toBeDefined();
      const input = screen.getByLabelText(/Endpoint Name/i);
      expect(document.activeElement).toBe(input);
      expect(screen.getByText(/Auto-Generated on Creation/i)).toBeDefined();
      expect(screen.getByRole("button", { name: "Cancel" })).toBeDefined();
      expect(
        screen.getByRole("button", { name: "Create Endpoint" }),
      ).toBeDefined();
    });

    it("validates empty, whitespace, min (<3), and max (>50) trimmed lengths", async () => {
      render(
        <CreateEndpointDialog
          projectId={PROJECT_ID}
          open={true}
          onOpenChange={vi.fn()}
        />,
      );

      const input = screen.getByLabelText(/Endpoint Name/i) as HTMLInputElement;
      const submit = screen.getByRole("button", { name: "Create Endpoint" });

      fireEvent.click(submit);
      expect(screen.getByRole("alert").textContent).toBe(
        "Endpoint name is required",
      );
      expect(input.getAttribute("aria-invalid")).toBe("true");

      fireEvent.change(input, { target: { value: "  ab  " } });
      fireEvent.click(submit);
      expect(screen.getByRole("alert").textContent).toBe(
        "Endpoint name must be at least 3 characters",
      );

      fireEvent.change(input, { target: { value: "a".repeat(51) } });
      fireEvent.click(submit);
      expect(screen.getByRole("alert").textContent).toBe(
        "Endpoint name must be at most 50 characters",
      );
      expect(api.endpoints.create).not.toHaveBeenCalled();
    });

    it("trims whitespace, creates endpoint, closes dialog, and invokes onCreated", async () => {
      const onOpenChange = vi.fn();
      const onCreated = vi.fn();
      vi.mocked(api.endpoints.create).mockResolvedValueOnce(ENDPOINT_ONE);

      render(
        <CreateEndpointDialog
          projectId={PROJECT_ID}
          open={true}
          onOpenChange={onOpenChange}
          onCreated={onCreated}
        />,
      );

      const input = screen.getByLabelText(/Endpoint Name/i);
      fireEvent.change(input, { target: { value: "  Checkout API  " } });
      fireEvent.click(screen.getByRole("button", { name: "Create Endpoint" }));

      await waitFor(() => {
        expect(api.endpoints.create).toHaveBeenCalledWith(PROJECT_ID, {
          name: "Checkout API",
        });
      });
      expect(onOpenChange).toHaveBeenCalledWith(false);
      expect(onCreated).toHaveBeenCalledWith(ENDPOINT_ONE);
    });

    it("shows API error without closing, prevents duplicate submits, and blocks dismissal while pending", async () => {
      const onOpenChange = vi.fn();
      let resolveCreate!: (endpoint: typeof ENDPOINT_ONE) => void;
      vi.mocked(api.endpoints.create)
        .mockRejectedValueOnce(
          new ApiError({
            status: 404,
            message: "Project not found",
            isNetworkError: false,
          }),
        )
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveCreate = resolve;
            }),
        );

      render(
        <CreateEndpointDialog
          projectId={PROJECT_ID}
          open={true}
          onOpenChange={onOpenChange}
        />,
      );

      const input = screen.getByLabelText(/Endpoint Name/i) as HTMLInputElement;
      const submit = screen.getByRole("button", { name: "Create Endpoint" });
      const dialog = screen.getByRole("dialog") as HTMLDialogElement;

      fireEvent.change(input, { target: { value: "Payments API" } });
      fireEvent.click(submit);

      await waitFor(() => {
        expect(screen.getByRole("alert").textContent).toBe("Project not found");
      });
      expect(onOpenChange).not.toHaveBeenCalledWith(false);

      // Pending + duplicate click lock + Escape blocked
      fireEvent.click(submit);
      fireEvent.click(submit);
      expect(api.endpoints.create).toHaveBeenCalledTimes(2);
      expect(screen.getByRole("status").textContent).toBe("Creating...");
      expect(
        (screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement)
          .disabled,
      ).toBe(true);

      fireEvent(dialog, new Event("cancel", { cancelable: true }));
      expect(onOpenChange).not.toHaveBeenCalledWith(false);

      resolveCreate(ENDPOINT_ONE);
      await waitFor(() => {
        expect(onOpenChange).toHaveBeenCalledWith(false);
      });
    });

    it("accepts exactly 3 and 50 trimmed characters", async () => {
      const onOpenChange = vi.fn();
      const onCreated = vi.fn();
      const threeCharEndpoint = { ...ENDPOINT_ONE, name: "abc" };
      const fiftyCharName = "a".repeat(50);
      const fiftyCharEndpoint = { ...ENDPOINT_TWO, name: fiftyCharName };

      vi.mocked(api.endpoints.create)
        .mockResolvedValueOnce(threeCharEndpoint)
        .mockResolvedValueOnce(fiftyCharEndpoint);

      const { rerender } = render(
        <CreateEndpointDialog
          projectId={PROJECT_ID}
          open={true}
          onOpenChange={onOpenChange}
          onCreated={onCreated}
        />,
      );

      const input = screen.getByLabelText(/Endpoint Name/i) as HTMLInputElement;
      fireEvent.change(input, { target: { value: "  abc  " } });
      fireEvent.click(screen.getByRole("button", { name: "Create Endpoint" }));

      await waitFor(() => {
        expect(api.endpoints.create).toHaveBeenCalledWith(PROJECT_ID, {
          name: "abc",
        });
      });
      expect(onCreated).toHaveBeenCalledWith(threeCharEndpoint);

      rerender(
        <CreateEndpointDialog
          projectId={PROJECT_ID}
          open={false}
          onOpenChange={onOpenChange}
          onCreated={onCreated}
        />,
      );
      rerender(
        <CreateEndpointDialog
          projectId={PROJECT_ID}
          open={true}
          onOpenChange={onOpenChange}
          onCreated={onCreated}
        />,
      );

      const reopenedInput = screen.getByLabelText(/Endpoint Name/i) as HTMLInputElement;
      fireEvent.change(reopenedInput, { target: { value: ` ${fiftyCharName} ` } });
      fireEvent.click(screen.getByRole("button", { name: "Create Endpoint" }));

      await waitFor(() => {
        expect(api.endpoints.create).toHaveBeenCalledWith(PROJECT_ID, {
          name: fiftyCharName,
        });
      });
      expect(onCreated).toHaveBeenCalledWith(fiftyCharEndpoint);
    });

    it("resets form input and errors when closed and reopened", async () => {
      const onOpenChange = vi.fn();
      vi.mocked(api.endpoints.create).mockRejectedValueOnce(
        new ApiError({
          status: 400,
          message: "Creation failed",
          isNetworkError: false,
        }),
      );

      const { rerender } = render(
        <CreateEndpointDialog
          projectId={PROJECT_ID}
          open={true}
          onOpenChange={onOpenChange}
        />,
      );

      const input = screen.getByLabelText(/Endpoint Name/i) as HTMLInputElement;
      fireEvent.change(input, { target: { value: "Orders API" } });
      fireEvent.click(screen.getByRole("button", { name: "Create Endpoint" }));

      await waitFor(() => {
        expect(screen.getByRole("alert").textContent).toBe("Creation failed");
      });

      rerender(
        <CreateEndpointDialog
          projectId={PROJECT_ID}
          open={false}
          onOpenChange={onOpenChange}
        />,
      );
      rerender(
        <CreateEndpointDialog
          projectId={PROJECT_ID}
          open={true}
          onOpenChange={onOpenChange}
        />,
      );

      const reopenedInput = screen.getByLabelText(/Endpoint Name/i) as HTMLInputElement;
      expect(reopenedInput.value).toBe("");
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("suppresses stale close, callbacks, and errors when projectId switches during pending create", async () => {
      const onOpenChange = vi.fn();
      const onCreated = vi.fn();
      let resolveStale!: (endpoint: typeof ENDPOINT_ONE) => void;
      let rejectStale!: (error: Error) => void;

      vi.mocked(api.endpoints.create)
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveStale = resolve;
            }),
        )
        .mockImplementationOnce(
          () =>
            new Promise((_, reject) => {
              rejectStale = reject;
            }),
        );

      const { rerender } = render(
        <CreateEndpointDialog
          projectId={PROJECT_ID}
          open={true}
          onOpenChange={onOpenChange}
          onCreated={onCreated}
        />,
      );

      const input = screen.getByLabelText(/Endpoint Name/i) as HTMLInputElement;
      fireEvent.change(input, { target: { value: "Stale Endpoint" } });
      fireEvent.click(screen.getByRole("button", { name: "Create Endpoint" }));
      expect(screen.getByRole("status").textContent).toBe("Creating...");

      // Switch project while first request is pending; dialog must unlock immediately
      rerender(
        <CreateEndpointDialog
          projectId="proj-2"
          open={true}
          onOpenChange={onOpenChange}
          onCreated={onCreated}
        />,
      );

      expect(screen.queryByRole("status")).toBeNull();
      expect(
        (screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false);

      // Resolving the stale request must not close or invoke onCreated
      resolveStale(ENDPOINT_ONE);
      await waitFor(() => {
        expect(api.endpoints.create).toHaveBeenCalledTimes(1);
      });
      expect(onOpenChange).not.toHaveBeenCalledWith(false);
      expect(onCreated).not.toHaveBeenCalled();

      // Start second request for proj-2, then switch to proj-3 before it rejects
      fireEvent.change(screen.getByLabelText(/Endpoint Name/i), {
        target: { value: "Another Stale" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Create Endpoint" }));

      rerender(
        <CreateEndpointDialog
          projectId="proj-3"
          open={true}
          onOpenChange={onOpenChange}
          onCreated={onCreated}
        />,
      );

      rejectStale(
        new ApiError({
          status: 500,
          message: "Stale create error",
          isNetworkError: false,
        }),
      );
      await waitFor(() => {
        expect(screen.queryByRole("alert")).toBeNull();
      });
    });

    it("ignores pending create resolution after unmount", async () => {
      const onOpenChange = vi.fn();
      const onCreated = vi.fn();
      let resolveCreate!: (endpoint: typeof ENDPOINT_ONE) => void;

      vi.mocked(api.endpoints.create).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveCreate = resolve;
          }),
      );

      const { unmount } = render(
        <CreateEndpointDialog
          projectId={PROJECT_ID}
          open={true}
          onOpenChange={onOpenChange}
          onCreated={onCreated}
        />,
      );

      fireEvent.change(screen.getByLabelText(/Endpoint Name/i), {
        target: { value: "Unmounted API" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Create Endpoint" }));

      unmount();
      resolveCreate(ENDPOINT_ONE);
      await Promise.resolve();
      await Promise.resolve();

      expect(onOpenChange).not.toHaveBeenCalled();
      expect(onCreated).not.toHaveBeenCalled();
    });
  });

  describe("RenameEndpointDialog", () => {
    it("prepopulates endpoint name, focuses input, and validates 3-50 trimmed characters", () => {
      render(
        <RenameEndpointDialog
          projectId={PROJECT_ID}
          endpoint={ENDPOINT_ONE}
          open={true}
          onOpenChange={vi.fn()}
        />,
      );

      const input = screen.getByLabelText(/Endpoint Name/i) as HTMLInputElement;
      expect(input.value).toBe(ENDPOINT_ONE.name);
      expect(document.activeElement).toBe(input);

      fireEvent.change(input, { target: { value: "  x " } });
      fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
      expect(screen.getByRole("alert").textContent).toBe(
        "Endpoint name must be at least 3 characters",
      );

      fireEvent.change(input, { target: { value: "z".repeat(51) } });
      fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
      expect(screen.getByRole("alert").textContent).toBe(
        "Endpoint name must be at most 50 characters",
      );
      expect(api.endpoints.update).not.toHaveBeenCalled();
    });

    it("updates endpoint, handles API error, prevents duplicate submits, and guards stale target changes", async () => {
      const onOpenChange = vi.fn();
      const onRenamed = vi.fn();
      const updated = { ...ENDPOINT_ONE, name: "Checkout v2" };
      let rejectStale!: (error: Error) => void;

      vi.mocked(api.endpoints.update)
        .mockResolvedValueOnce(updated)
        .mockRejectedValueOnce(
          new ApiError({
            status: 404,
            message: "Resource not found",
            isNetworkError: false,
          }),
        )
        .mockImplementationOnce(
          () =>
            new Promise((_, reject) => {
              rejectStale = reject;
            }),
        );

      const { rerender } = render(
        <RenameEndpointDialog
          projectId={PROJECT_ID}
          endpoint={ENDPOINT_ONE}
          open={true}
          onOpenChange={onOpenChange}
          onRenamed={onRenamed}
        />,
      );

      const input = screen.getByLabelText(/Endpoint Name/i);
      fireEvent.change(input, { target: { value: "  Checkout v2  " } });
      fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

      await waitFor(() => {
        expect(api.endpoints.update).toHaveBeenCalledWith(
          PROJECT_ID,
          ENDPOINT_ONE.id,
          { name: "Checkout v2" },
        );
      });
      expect(onOpenChange).toHaveBeenCalledWith(false);
      expect(onRenamed).toHaveBeenCalledWith(updated);

      // Re-open, fail once, then test duplicate lock + stale target switch
      onOpenChange.mockClear();
      fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
      await waitFor(() => {
        expect(screen.getByRole("alert").textContent).toBe(
          "Resource not found",
        );
      });

      const saveBtn = screen.getByRole("button", { name: "Save Changes" });
      fireEvent.click(saveBtn);
      fireEvent.click(saveBtn);
      expect(api.endpoints.update).toHaveBeenCalledTimes(3);

      // Switch target endpoint while pending; error from old target must not show
      rerender(
        <RenameEndpointDialog
          projectId={PROJECT_ID}
          endpoint={ENDPOINT_TWO}
          open={true}
          onOpenChange={onOpenChange}
        />,
      );
      expect((screen.getByLabelText(/Endpoint Name/i) as HTMLInputElement).value).toBe(
        ENDPOINT_TWO.name,
      );

      rejectStale(
        new ApiError({
          status: 500,
          message: "Stale rename error",
          isNetworkError: false,
        }),
      );
      await waitFor(() => {
        expect(screen.queryByRole("alert")).toBeNull();
      });
    });

    it("calls onOpenChange(false) on cancel and blocks dismissal while rename is pending", async () => {
      const onOpenChange = vi.fn();
      let resolveUpdate!: (endpoint: typeof ENDPOINT_ONE) => void;

      vi.mocked(api.endpoints.update).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveUpdate = resolve;
          }),
      );

      render(
        <RenameEndpointDialog
          projectId={PROJECT_ID}
          endpoint={ENDPOINT_ONE}
          open={true}
          onOpenChange={onOpenChange}
        />,
      );

      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(onOpenChange).toHaveBeenCalledWith(false);
      expect(api.endpoints.update).not.toHaveBeenCalled();

      onOpenChange.mockClear();
      fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

      expect(screen.getByRole("status").textContent).toBe("Saving...");
      expect(
        (screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement)
          .disabled,
      ).toBe(true);

      const dialog = screen.getByRole("dialog") as HTMLDialogElement;
      fireEvent(dialog, new Event("cancel", { cancelable: true }));
      expect(onOpenChange).not.toHaveBeenCalledWith(false);

      resolveUpdate(ENDPOINT_ONE);
      await waitFor(() => {
        expect(onOpenChange).toHaveBeenCalledWith(false);
      });
    });

    it("suppresses stale rename success callback and ignores resolution after unmount", async () => {
      const onOpenChange = vi.fn();
      const onRenamed = vi.fn();
      let resolveStale!: (endpoint: typeof ENDPOINT_ONE) => void;
      let resolveUnmounted!: (endpoint: typeof ENDPOINT_TWO) => void;

      vi.mocked(api.endpoints.update)
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveStale = resolve;
            }),
        )
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveUnmounted = resolve;
            }),
        );

      const { rerender, unmount } = render(
        <RenameEndpointDialog
          projectId={PROJECT_ID}
          endpoint={ENDPOINT_ONE}
          open={true}
          onOpenChange={onOpenChange}
          onRenamed={onRenamed}
        />,
      );

      fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

      rerender(
        <RenameEndpointDialog
          projectId={PROJECT_ID}
          endpoint={ENDPOINT_TWO}
          open={true}
          onOpenChange={onOpenChange}
          onRenamed={onRenamed}
        />,
      );

      expect(screen.queryByRole("status")).toBeNull();
      resolveStale({ ...ENDPOINT_ONE, name: "Stale Name" });
      await Promise.resolve();
      await Promise.resolve();

      expect(onOpenChange).not.toHaveBeenCalledWith(false);
      expect(onRenamed).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
      unmount();
      resolveUnmounted({ ...ENDPOINT_TWO, name: "Unmounted Name" });
      await Promise.resolve();
      await Promise.resolve();

      expect(onOpenChange).not.toHaveBeenCalled();
      expect(onRenamed).not.toHaveBeenCalled();
    });
  });

  describe("DeleteEndpointDialog", () => {
    it("displays cascade warning and requires exact case-sensitive untrimmed match", () => {
      render(
        <DeleteEndpointDialog
          projectId={PROJECT_ID}
          endpoint={ENDPOINT_ONE}
          open={true}
          onOpenChange={vi.fn()}
        />,
      );

      expect(screen.getByText("Routes")).toBeDefined();
      expect(screen.getByText("Conditional scenarios")).toBeDefined();
      expect(screen.getByText("API keys")).toBeDefined();
      expect(screen.getByText("CORS settings")).toBeDefined();
      expect(screen.getByText("Request history")).toBeDefined();
      expect(screen.getByText("This action cannot be undone.")).toBeDefined();

      const confirmInput = screen.getByLabelText(
        new RegExp(`Type ${ENDPOINT_ONE.name} to confirm deletion`),
      ) as HTMLInputElement;
      const deleteBtn = screen.getByRole("button", {
        name: "Delete Endpoint",
      }) as HTMLButtonElement;

      expect(document.activeElement).toBe(confirmInput);
      expect(deleteBtn.disabled).toBe(true);

      // Case mismatch
      fireEvent.change(confirmInput, { target: { value: "checkout api" } });
      expect(deleteBtn.disabled).toBe(true);

      // Leading/trailing whitespace mismatch
      fireEvent.change(confirmInput, {
        target: { value: ` ${ENDPOINT_ONE.name} ` },
      });
      expect(deleteBtn.disabled).toBe(true);

      // Exact match
      fireEvent.change(confirmInput, { target: { value: ENDPOINT_ONE.name } });
      expect(deleteBtn.disabled).toBe(false);
    });

    it("deletes endpoint, handles API error, prevents duplicate submits, and blocks Escape while pending", async () => {
      const onOpenChange = vi.fn();
      const onDeleted = vi.fn();
      let resolveDelete!: () => void;

      vi.mocked(api.endpoints.delete)
        .mockRejectedValueOnce(
          new ApiError({
            status: 500,
            message: "Delete failed",
            isNetworkError: false,
          }),
        )
        .mockImplementationOnce(
          () =>
            new Promise<void>((resolve) => {
              resolveDelete = resolve;
            }),
        );

      render(
        <DeleteEndpointDialog
          projectId={PROJECT_ID}
          endpoint={ENDPOINT_ONE}
          open={true}
          onOpenChange={onOpenChange}
          onDeleted={onDeleted}
        />,
      );

      const confirmInput = screen.getByLabelText(
        new RegExp(`Type ${ENDPOINT_ONE.name} to confirm deletion`),
      ) as HTMLInputElement;
      const deleteBtn = screen.getByRole("button", { name: "Delete Endpoint" });
      const dialog = screen.getByRole("dialog") as HTMLDialogElement;

      fireEvent.change(confirmInput, { target: { value: ENDPOINT_ONE.name } });
      fireEvent.click(deleteBtn);

      await waitFor(() => {
        expect(screen.getByRole("alert").textContent).toBe("Delete failed");
      });
      expect(onOpenChange).not.toHaveBeenCalledWith(false);

      // Pending + duplicate click lock + Escape blocked
      fireEvent.click(deleteBtn);
      fireEvent.click(deleteBtn);
      expect(api.endpoints.delete).toHaveBeenCalledTimes(2);
      expect(screen.getByRole("status").textContent).toBe("Deleting...");

      fireEvent(dialog, new Event("cancel", { cancelable: true }));
      expect(onOpenChange).not.toHaveBeenCalledWith(false);

      resolveDelete();
      await waitFor(() => {
        expect(onOpenChange).toHaveBeenCalledWith(false);
      });
      expect(onDeleted).toHaveBeenCalledWith(ENDPOINT_ONE.id);
    });

    it("calls onOpenChange(false) on cancel without deleting", () => {
      const onOpenChange = vi.fn();

      render(
        <DeleteEndpointDialog
          projectId={PROJECT_ID}
          endpoint={ENDPOINT_ONE}
          open={true}
          onOpenChange={onOpenChange}
        />,
      );

      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(onOpenChange).toHaveBeenCalledWith(false);
      expect(api.endpoints.delete).not.toHaveBeenCalled();
    });

    it("clears confirmation, unlocks, and suppresses stale callbacks when target switches during pending delete", async () => {
      const onOpenChange = vi.fn();
      const onDeleted = vi.fn();
      let resolveStale!: () => void;
      let rejectStale!: (error: Error) => void;

      vi.mocked(api.endpoints.delete)
        .mockImplementationOnce(
          () =>
            new Promise<void>((resolve) => {
              resolveStale = resolve;
            }),
        )
        .mockImplementationOnce(
          () =>
            new Promise<void>((_, reject) => {
              rejectStale = reject;
            }),
        );

      const { rerender } = render(
        <DeleteEndpointDialog
          projectId={PROJECT_ID}
          endpoint={ENDPOINT_ONE}
          open={true}
          onOpenChange={onOpenChange}
          onDeleted={onDeleted}
        />,
      );

      const confirmInput = screen.getByLabelText(
        new RegExp(`Type ${ENDPOINT_ONE.name} to confirm deletion`),
      ) as HTMLInputElement;
      fireEvent.change(confirmInput, { target: { value: ENDPOINT_ONE.name } });
      fireEvent.click(screen.getByRole("button", { name: "Delete Endpoint" }));
      expect(screen.getByRole("status").textContent).toBe("Deleting...");

      // Switch target while pending
      rerender(
        <DeleteEndpointDialog
          projectId={PROJECT_ID}
          endpoint={ENDPOINT_TWO}
          open={true}
          onOpenChange={onOpenChange}
          onDeleted={onDeleted}
        />,
      );

      const newInput = screen.getByLabelText(
        new RegExp(`Type ${ENDPOINT_TWO.name} to confirm deletion`),
      ) as HTMLInputElement;
      expect(newInput.value).toBe("");
      expect(screen.queryByRole("status")).toBeNull();
      expect(
        (screen.getByRole("button", { name: "Delete Endpoint" }) as HTMLButtonElement)
          .disabled,
      ).toBe(true);

      resolveStale();
      await Promise.resolve();
      await Promise.resolve();
      expect(onOpenChange).not.toHaveBeenCalledWith(false);
      expect(onDeleted).not.toHaveBeenCalled();

      // Submit for ENDPOINT_TWO, switch to ENDPOINT_ONE before error settles
      fireEvent.change(newInput, { target: { value: ENDPOINT_TWO.name } });
      fireEvent.click(screen.getByRole("button", { name: "Delete Endpoint" }));

      rerender(
        <DeleteEndpointDialog
          projectId={PROJECT_ID}
          endpoint={ENDPOINT_ONE}
          open={true}
          onOpenChange={onOpenChange}
          onDeleted={onDeleted}
        />,
      );

      rejectStale(
        new ApiError({
          status: 500,
          message: "Stale delete error",
          isNetworkError: false,
        }),
      );
      await waitFor(() => {
        expect(screen.queryByRole("alert")).toBeNull();
      });
    });

    it("ignores pending delete resolution after unmount", async () => {
      const onOpenChange = vi.fn();
      const onDeleted = vi.fn();
      let resolveDelete!: () => void;

      vi.mocked(api.endpoints.delete).mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveDelete = resolve;
          }),
      );

      const { unmount } = render(
        <DeleteEndpointDialog
          projectId={PROJECT_ID}
          endpoint={ENDPOINT_ONE}
          open={true}
          onOpenChange={onOpenChange}
          onDeleted={onDeleted}
        />,
      );

      fireEvent.change(
        screen.getByLabelText(
          new RegExp(`Type ${ENDPOINT_ONE.name} to confirm deletion`),
        ),
        { target: { value: ENDPOINT_ONE.name } },
      );
      fireEvent.click(screen.getByRole("button", { name: "Delete Endpoint" }));

      unmount();
      resolveDelete();
      await Promise.resolve();
      await Promise.resolve();

      expect(onOpenChange).not.toHaveBeenCalled();
      expect(onDeleted).not.toHaveBeenCalled();
    });
  });
});
