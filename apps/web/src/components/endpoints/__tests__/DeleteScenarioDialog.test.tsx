// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import { api, ApiError, type Scenario } from "../../../lib/api";
import { DeleteScenarioDialog } from "../DeleteScenarioDialog";

vi.mock("../../../lib/api", async () => {
  const actual = await vi.importActual<typeof import("../../../lib/api")>(
    "../../../lib/api",
  );
  return {
    ...actual,
    api: {
      ...actual.api,
      scenarios: {
        ...actual.api.scenarios,
        delete: vi.fn(),
      },
    },
  };
});

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const ENDPOINT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ROUTE_ID = "r-1";

const CONDITIONAL_SCENARIO: Scenario = {
  id: "sc-cond-1",
  routeId: ROUTE_ID,
  name: "rate-limited",
  isDefault: false,
  priority: 500,
  statusCode: 429,
  responseBody: null,
  responseHeaders: null,
  delayMs: 0,
  failureType: "http_error",
  createdAt: "2026-12-01T10:05:00.000Z",
  updatedAt: "2026-12-01T10:05:00.000Z",
  conditions: [],
};

describe("DeleteScenarioDialog", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("shows scenario name, permanent warning, default-scenario rule, and deletes without typed confirmation", async () => {
    const onOpenChange = vi.fn();
    const onDeleted = vi.fn();
    vi.mocked(api.scenarios.delete).mockResolvedValueOnce(undefined);

    render(
      <DeleteScenarioDialog
        projectId={PROJECT_ID}
        endpointId={ENDPOINT_ID}
        routeId={ROUTE_ID}
        scenario={CONDITIONAL_SCENARIO}
        open={true}
        onOpenChange={onOpenChange}
        onDeleted={onDeleted}
      />,
    );

    expect(screen.getByText("rate-limited")).toBeDefined();
    expect(
      screen.getByText("This action is permanent and cannot be undone."),
    ).toBeDefined();
    expect(
      screen.getByText(/default scenario cannot be deleted/i),
    ).toBeDefined();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "Delete Scenario" }));

    await waitFor(() => {
      expect(api.scenarios.delete).toHaveBeenCalledWith(
        PROJECT_ID,
        ENDPOINT_ID,
        ROUTE_ID,
        CONDITIONAL_SCENARIO.id,
      );
    });

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onDeleted).toHaveBeenCalledWith(CONDITIONAL_SCENARIO.id);
  });

  it("prevents duplicate submissions, shows error on failure, and allows retry", async () => {
    let rejectDelete!: (err: Error) => void;
    const onOpenChange = vi.fn();
    const onDeleted = vi.fn();

    vi.mocked(api.scenarios.delete)
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectDelete = reject;
          }),
      )
      .mockResolvedValueOnce(undefined);

    render(
      <DeleteScenarioDialog
        projectId={PROJECT_ID}
        endpointId={ENDPOINT_ID}
        routeId={ROUTE_ID}
        scenario={CONDITIONAL_SCENARIO}
        open={true}
        onOpenChange={onOpenChange}
        onDeleted={onDeleted}
      />,
    );

    const deleteBtn = screen.getByRole("button", { name: "Delete Scenario" });
    fireEvent.click(deleteBtn);
    fireEvent.click(deleteBtn);
    expect(api.scenarios.delete).toHaveBeenCalledTimes(1);

    rejectDelete(
      new ApiError({
        status: 500,
        message: "Delete failed",
        isNetworkError: false,
      }),
    );

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe("Delete failed");
    });
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(onDeleted).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Delete Scenario" }));
    await waitFor(() => {
      expect(onDeleted).toHaveBeenCalledWith(CONDITIONAL_SCENARIO.id);
    });
  });

  it("ignores stale delete resolution after route switch or unmount", async () => {
    let resolveDelete!: () => void;
    const onOpenChange = vi.fn();
    const onDeleted = vi.fn();

    vi.mocked(api.scenarios.delete).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveDelete = resolve;
        }),
    );

    const { rerender, unmount } = render(
      <DeleteScenarioDialog
        projectId={PROJECT_ID}
        endpointId={ENDPOINT_ID}
        routeId={ROUTE_ID}
        scenario={CONDITIONAL_SCENARIO}
        open={true}
        onOpenChange={onOpenChange}
        onDeleted={onDeleted}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete Scenario" }));

    rerender(
      <DeleteScenarioDialog
        projectId={PROJECT_ID}
        endpointId={ENDPOINT_ID}
        routeId="r-2"
        scenario={CONDITIONAL_SCENARIO}
        open={true}
        onOpenChange={onOpenChange}
        onDeleted={onDeleted}
      />,
    );

    resolveDelete();
    await Promise.resolve();
    await Promise.resolve();

    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(onDeleted).not.toHaveBeenCalled();

    unmount();
  });

  it("disables deletion and blocks api.scenarios.delete when scenario isDefault is true", () => {
    const defaultScenario: Scenario = {
      ...CONDITIONAL_SCENARIO,
      id: "sc-default",
      name: "success",
      isDefault: true,
      priority: null,
    };

    render(
      <DeleteScenarioDialog
        projectId={PROJECT_ID}
        endpointId={ENDPOINT_ID}
        routeId={ROUTE_ID}
        scenario={defaultScenario}
        open={true}
        onOpenChange={vi.fn()}
      />,
    );

    expect(
      screen.getByText(/default scenario cannot be deleted/i),
    ).toBeDefined();

    const deleteBtn = screen.getByRole("button", {
      name: "Delete Scenario",
    }) as HTMLButtonElement;
    expect(deleteBtn.disabled).toBe(true);

    fireEvent.click(deleteBtn);
    expect(api.scenarios.delete).not.toHaveBeenCalled();
  });

  it("disables Cancel, blocks close/Escape, and prevents duplicate submits while deletion is pending", async () => {
    let resolveDelete!: () => void;
    const onOpenChange = vi.fn();
    const onDeleted = vi.fn();

    vi.mocked(api.scenarios.delete).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveDelete = resolve;
        }),
    );

    render(
      <DeleteScenarioDialog
        projectId={PROJECT_ID}
        endpointId={ENDPOINT_ID}
        routeId={ROUTE_ID}
        scenario={CONDITIONAL_SCENARIO}
        open={true}
        onOpenChange={onOpenChange}
        onDeleted={onDeleted}
      />,
    );

    const deleteBtn = screen.getByRole("button", { name: "Delete Scenario" });
    fireEvent.click(deleteBtn);
    fireEvent.click(deleteBtn);

    expect(api.scenarios.delete).toHaveBeenCalledTimes(1);

    const cancelBtn = screen.getByRole("button", {
      name: "Cancel",
    }) as HTMLButtonElement;
    expect(cancelBtn.disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onOpenChange).not.toHaveBeenCalledWith(false);

    resolveDelete();
    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
    expect(onDeleted).toHaveBeenCalledWith(CONDITIONAL_SCENARIO.id);
  });

  it("suppresses stale success and error responses when projectId or endpointId switches during pending deletion", async () => {
    let resolveProjectSwitch!: () => void;
    let rejectEndpointSwitch!: (err: Error) => void;
    const onOpenChange = vi.fn();
    const onDeleted = vi.fn();

    vi.mocked(api.scenarios.delete)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveProjectSwitch = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectEndpointSwitch = reject;
          }),
      );

    const { rerender } = render(
      <DeleteScenarioDialog
        projectId={PROJECT_ID}
        endpointId={ENDPOINT_ID}
        routeId={ROUTE_ID}
        scenario={CONDITIONAL_SCENARIO}
        open={true}
        onOpenChange={onOpenChange}
        onDeleted={onDeleted}
      />,
    );

    // Switch projectId while deletion is pending
    fireEvent.click(screen.getByRole("button", { name: "Delete Scenario" }));
    rerender(
      <DeleteScenarioDialog
        projectId="22222222-2222-4222-8222-222222222222"
        endpointId={ENDPOINT_ID}
        routeId={ROUTE_ID}
        scenario={CONDITIONAL_SCENARIO}
        open={true}
        onOpenChange={onOpenChange}
        onDeleted={onDeleted}
      />,
    );

    resolveProjectSwitch();
    await Promise.resolve();
    await Promise.resolve();

    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(onDeleted).not.toHaveBeenCalled();

    // Switch endpointId while deletion is pending -> stale error suppressed
    fireEvent.click(screen.getByRole("button", { name: "Delete Scenario" }));
    rerender(
      <DeleteScenarioDialog
        projectId="22222222-2222-4222-8222-222222222222"
        endpointId="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
        routeId={ROUTE_ID}
        scenario={CONDITIONAL_SCENARIO}
        open={true}
        onOpenChange={onOpenChange}
        onDeleted={onDeleted}
      />,
    );

    rejectEndpointSwitch(
      new ApiError({
        status: 500,
        message: "Stale delete error",
        isNetworkError: false,
      }),
    );
    await Promise.resolve();
    await Promise.resolve();

    expect(screen.queryByRole("alert")).toBeNull();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(onDeleted).not.toHaveBeenCalled();
  });
});
