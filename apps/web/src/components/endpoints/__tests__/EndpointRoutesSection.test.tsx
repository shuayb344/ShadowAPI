// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

import { api, ApiError, type Route } from "../../../lib/api";
import { EndpointRoutesSection } from "../EndpointRoutesSection";

vi.mock("../../../lib/api", async () => {
  const actual = await vi.importActual<typeof import("../../../lib/api")>(
    "../../../lib/api",
  );
  return {
    ...actual,
    api: {
      ...actual.api,
      routes: {
        ...actual.api.routes,
        list: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      scenarios: {
        ...actual.api.scenarios,
        list: vi.fn(),
      },
    },
  };
});

const PROJECT_ONE_ID = "11111111-1111-4111-8111-111111111111";
const PROJECT_TWO_ID = "22222222-2222-4222-8222-222222222222";
const ENDPOINT_ONE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ENDPOINT_TWO_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const ROUTE_ONE: Route = {
  id: "r-1",
  endpointId: ENDPOINT_ONE_ID,
  method: "GET",
  path: "/users",
  isEnabled: true,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
};

const ROUTE_TWO: Route = {
  id: "r-2",
  endpointId: ENDPOINT_ONE_ID,
  method: "POST",
  path: "/orders",
  isEnabled: false,
  createdAt: "2026-12-02T10:00:00.000Z",
  updatedAt: "2026-12-02T10:00:00.000Z",
};

const ENDPOINT_TWO_ROUTE: Route = {
  id: "r-3",
  endpointId: ENDPOINT_TWO_ID,
  method: "DELETE",
  path: "/sessions",
  isEnabled: true,
  createdAt: "2026-12-03T10:00:00.000Z",
  updatedAt: "2026-12-03T10:00:00.000Z",
};

describe("EndpointRoutesSection", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("shows loading state, handles fetch failure, and retries successfully", async () => {
    let rejectInitial!: (err: Error) => void;

    vi.mocked(api.routes.list)
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectInitial = reject;
          }),
      )
      .mockResolvedValueOnce([ROUTE_ONE]);

    render(
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    expect(screen.getByRole("status").textContent).toBe("Loading routes...");
    expect(api.routes.list).toHaveBeenCalledWith(
      PROJECT_ONE_ID,
      ENDPOINT_ONE_ID,
      { signal: expect.any(AbortSignal) },
    );

    rejectInitial(
      new ApiError({
        status: 500,
        message: "Failed to load routes",
        isNetworkError: false,
      }),
    );

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Failed to load routes",
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(screen.getByRole("table", { name: "Routes" })).toBeDefined();
    });
    expect(
      within(screen.getByRole("table", { name: "Routes" })).getByText("/users"),
    ).toBeDefined();
    expect(api.routes.list).toHaveBeenCalledTimes(2);
  });

  it("renders empty state with Add Route CTA when endpoint has no routes", async () => {
    vi.mocked(api.routes.list).mockResolvedValueOnce([]);

    render(
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "No routes yet" })).toBeDefined();
    });

    const addButtons = screen.getAllByRole("button", { name: "Add Route" });
    expect(addButtons.length).toBe(2);
    fireEvent.click(addButtons[1]);
    expect(screen.getByRole("dialog", { name: "Add Route" })).toBeDefined();
  });

  it("creates a route, handles 409 duplicate conflict, and prevents duplicate submissions", async () => {
    const createdRoute: Route = {
      id: "r-new",
      endpointId: ENDPOINT_ONE_ID,
      method: "POST",
      path: "/payments",
      isEnabled: true,
      createdAt: "2026-12-05T00:00:00.000Z",
      updatedAt: "2026-12-05T00:00:00.000Z",
    };
    let resolveCreate!: (route: Route) => void;

    vi.mocked(api.routes.list).mockResolvedValueOnce([]);
    vi.mocked(api.routes.create)
      .mockRejectedValueOnce(
        new ApiError({
          status: 409,
          message: "Route already exists for this method and path",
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
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "No routes yet" })).toBeDefined();
    });

    fireEvent.click(screen.getAllByRole("button", { name: "Add Route" })[0]);
    const dialog = screen.getByRole("dialog", { name: "Add Route" });

    fireEvent.change(within(dialog).getByLabelText(/HTTP Method/i), {
      target: { value: "POST" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Path/i), {
      target: { value: "/payments" },
    });

    const submitBtn = within(dialog).getByRole("button", { name: "Add Route" });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(within(dialog).getByRole("alert").textContent).toBe(
        "Route already exists for this method and path",
      );
    });

    // Duplicate click lock while pending
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);
    expect(api.routes.create).toHaveBeenCalledTimes(2);
    expect(within(dialog).getByRole("status").textContent).toBe("Adding...");

    resolveCreate(createdRoute);
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    const table = screen.getByRole("table", { name: "Routes" });
    expect(table).toBeDefined();
    expect(within(table).getByText("/payments")).toBeDefined();
  });

  it("edits a route and updates the list from the server response", async () => {
    const updatedRoute: Route = {
      ...ROUTE_ONE,
      method: "PUT",
      path: "/v2/users",
      isEnabled: false,
    };

    vi.mocked(api.routes.list).mockResolvedValueOnce([ROUTE_ONE]);
    vi.mocked(api.routes.update).mockResolvedValueOnce(updatedRoute);

    render(
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(
        within(screen.getByRole("table", { name: "Routes" })).getByText(
          "/users",
        ),
      ).toBeDefined();
    });

    fireEvent.click(
      within(screen.getByRole("table", { name: "Routes" })).getByRole(
        "button",
        { name: /Edit route/i },
      ),
    );
    const dialog = screen.getByRole("dialog", { name: "Edit Route" });

    fireEvent.change(within(dialog).getByLabelText(/HTTP Method/i), {
      target: { value: "PUT" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Path/i), {
      target: { value: "/v2/users" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Status/i), {
      target: { value: "disabled" },
    });

    fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }));

    await waitFor(() => {
      expect(api.routes.update).toHaveBeenCalledWith(
        PROJECT_ONE_ID,
        ENDPOINT_ONE_ID,
        ROUTE_ONE.id,
        { method: "PUT", path: "/v2/users", isEnabled: false },
      );
    });

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    const table = screen.getByRole("table", { name: "Routes" });
    expect(within(table).getByText("/v2/users")).toBeDefined();
    expect(within(table).getByText("PUT")).toBeDefined();
    expect(within(table).getByText("Disabled")).toBeDefined();
  });

  it("preserves unsaved EditRouteDialog inputs when unrelated props change", async () => {
    vi.mocked(api.routes.list).mockResolvedValueOnce([ROUTE_ONE]);

    const { rerender } = render(
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(
        within(screen.getByRole("table", { name: "Routes" })).getByText(
          "/users",
        ),
      ).toBeDefined();
    });

    fireEvent.click(
      within(screen.getByRole("table", { name: "Routes" })).getByRole(
        "button",
        { name: /Edit route/i },
      ),
    );
    const dialog = screen.getByRole("dialog", { name: "Edit Route" });
    const pathInput = within(dialog).getByLabelText(/Path/i) as HTMLInputElement;

    fireEvent.change(pathInput, { target: { value: "/unsaved-path" } });
    expect(pathInput.value).toBe("/unsaved-path");

    // Re-render with identical target props (unrelated parent re-render)
    rerender(
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    expect(
      (within(dialog).getByLabelText(/Path/i) as HTMLInputElement).value,
    ).toBe("/unsaved-path");
  });

  it("toggles route enable/disable, prevents duplicate clicks, and preserves state on failure", async () => {
    let resolveToggle!: (route: Route) => void;
    const disabledRoute: Route = { ...ROUTE_ONE, isEnabled: false };

    vi.mocked(api.routes.list).mockResolvedValueOnce([ROUTE_ONE, ROUTE_TWO]);
    vi.mocked(api.routes.update)
      .mockRejectedValueOnce(
        new ApiError({
          status: 500,
          message: "Failed to toggle route",
          isNetworkError: false,
        }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveToggle = resolve;
          }),
      );

    render(
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(
        within(screen.getByRole("table", { name: "Routes" })).getByText(
          "/users",
        ),
      ).toBeDefined();
    });

    const firstRow = within(screen.getByRole("table", { name: "Routes" }))
      .getByText("/users")
      .closest("tr") as HTMLElement;
    const disableBtn = within(firstRow).getByRole("button", {
      name: "Disable route /users",
    });
    expect(disableBtn.textContent).toBe("");
    expect(disableBtn.querySelector("svg")).not.toBeNull();
    expect(disableBtn.className).toContain("hover:bg-warning-bg");

    // Failure preserves existing route list
    fireEvent.click(disableBtn);
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Failed to toggle route",
      );
    });
    expect(within(firstRow).getByText("Enabled")).toBeDefined();

    // Duplicate click lock while pending
    fireEvent.click(disableBtn);
    fireEvent.click(disableBtn);
    expect(api.routes.update).toHaveBeenCalledTimes(2);
    expect(within(firstRow).getByRole("status").textContent).toBe("Disabling...");
    expect(disableBtn.hasAttribute("disabled")).toBe(true);
    expect(disableBtn.getAttribute("aria-busy")).toBe("true");

    resolveToggle(disabledRoute);
    await waitFor(() => {
      expect(within(firstRow).getByText("Disabled")).toBeDefined();
    });
    expect(
      within(firstRow).getByRole("button", { name: "Enable route /users" }),
    ).toBeDefined();
  });

  it("deletes a route after confirmation explaining scenario cascade and history retention", async () => {
    vi.mocked(api.routes.list).mockResolvedValueOnce([ROUTE_ONE, ROUTE_TWO]);
    vi.mocked(api.routes.delete).mockResolvedValueOnce(undefined);

    render(
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(
        within(screen.getByRole("table", { name: "Routes" })).getByText(
          "/users",
        ),
      ).toBeDefined();
    });

    const firstRow = within(screen.getByRole("table", { name: "Routes" }))
      .getByText("/users")
      .closest("tr") as HTMLElement;

    // Edit and Delete share one 32px action rail with a hairline divider.
    const editBtn = within(firstRow).getByRole("button", {
      name: /Edit route/i,
    });
    const deleteBtn = within(firstRow).getByRole("button", {
      name: /Delete route/i,
    });
    const rail = deleteBtn.parentElement as HTMLElement;
    expect(rail).toBe(editBtn.parentElement);
    expect(rail.className).toContain("border-border-strong");
    expect(rail.className).toContain("bg-surface");
    expect(rail.children).toHaveLength(5);
    expect(editBtn.className).toContain("h-8");
    expect(editBtn.className).toContain("w-8");
    expect(deleteBtn.className).toContain("hover:text-destructive");
    expect(deleteBtn.className.split(" ")).not.toContain("text-destructive");

    // The rail sits on a hoverable row: its cell hover uses the raised tint,
    // not the row hover tint.
    expect(firstRow.className).toContain("hover:bg-surface-hover");
    expect(editBtn.className).toContain("hover:bg-surface-elevated");
    expect(editBtn.className).not.toContain("hover:bg-surface-hover");

    const powerBtn = within(firstRow).getByRole("button", {
      name: "Disable route /users",
    });
    expect(powerBtn.parentElement).toBe(rail);
    expect(powerBtn.className).toContain("hover:bg-warning-bg");

    fireEvent.click(deleteBtn);

    const dialog = screen.getByRole("dialog", { name: "Delete Route?" });
    expect(within(dialog).getByText("GET /users")).toBeDefined();
    expect(
      within(dialog).getByText("The route and its scenarios will be deleted."),
    ).toBeDefined();
    expect(
      within(dialog).getByText(
        /Historical request records remain, but their route reference becomes unavailable\./,
      ),
    ).toBeDefined();

    fireEvent.click(within(dialog).getByRole("button", { name: "Delete Route" }));

    await waitFor(() => {
      expect(api.routes.delete).toHaveBeenCalledWith(
        PROJECT_ONE_ID,
        ENDPOINT_ONE_ID,
        ROUTE_ONE.id,
      );
    });

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(screen.queryByText("/users")).toBeNull();
    expect(
      within(screen.getByRole("table", { name: "Routes" })).getByText(
        "/orders",
      ),
    ).toBeDefined();
  });

  it("hides stale routes, closes dialogs, aborts pending fetch, and ignores stale responses on target switch", async () => {
    let resolvePendingList!: (routes: Route[]) => void;
    let resolveStaleToggle!: (route: Route) => void;
    let capturedSignal!: AbortSignal;

    vi.mocked(api.routes.list)
      .mockResolvedValueOnce([ROUTE_ONE])
      .mockImplementationOnce((_projectId, _endpointId, options) => {
        capturedSignal = options?.signal as AbortSignal;
        return new Promise((resolve) => {
          resolvePendingList = resolve;
        });
      })
      .mockResolvedValueOnce([ENDPOINT_TWO_ROUTE]);

    vi.mocked(api.routes.update).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveStaleToggle = resolve;
        }),
    );

    const { rerender } = render(
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(
        within(screen.getByRole("table", { name: "Routes" })).getByText(
          "/users",
        ),
      ).toBeDefined();
    });

    // Open Add Route dialog and start toggle on Route 1
    fireEvent.click(screen.getByRole("button", { name: "Add Route" }));
    expect(screen.getByRole("dialog", { name: "Add Route" })).toBeDefined();
    fireEvent.click(
      within(screen.getByRole("table", { name: "Routes" })).getByRole(
        "button",
        { name: "Disable route /users" },
      ),
    );

    // Switch endpoint -> dialog closes, stale route hidden immediately
    rerender(
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_TWO_ID}
      />,
    );

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText("/users")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Loading routes...");
    expect(capturedSignal.aborted).toBe(false);

    // Switch project while Endpoint 2 fetch is pending -> aborts Endpoint 2 fetch
    rerender(
      <EndpointRoutesSection
        projectId={PROJECT_TWO_ID}
        endpointId={ENDPOINT_TWO_ID}
      />,
    );
    expect(capturedSignal.aborted).toBe(true);

    await waitFor(() => {
      expect(
        within(screen.getByRole("table", { name: "Routes" })).getByText(
          "/sessions",
        ),
      ).toBeDefined();
    });

    // Late resolutions from previous targets must not overwrite current list
    resolvePendingList([ROUTE_ONE]);
    resolveStaleToggle({ ...ROUTE_ONE, isEnabled: false });
    await Promise.resolve();
    await Promise.resolve();

    expect(
      within(screen.getByRole("table", { name: "Routes" })).getByText(
        "/sessions",
      ),
    ).toBeDefined();
    expect(screen.queryByText("/users")).toBeNull();
  });

  it("validates empty path, missing leading slash, and control characters before submitting", async () => {
    vi.mocked(api.routes.list).mockResolvedValueOnce([]);

    render(
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "No routes yet" })).toBeDefined();
    });

    fireEvent.click(screen.getAllByRole("button", { name: "Add Route" })[0]);
    const dialog = screen.getByRole("dialog", { name: "Add Route" });
    const pathInput = within(dialog).getByLabelText(/Path/i);
    const submitBtn = within(dialog).getByRole("button", { name: "Add Route" });

    // Empty path
    fireEvent.click(submitBtn);
    expect(within(dialog).getByRole("alert").textContent).toBe(
      "Route path is required",
    );

    // Missing leading slash
    fireEvent.change(pathInput, { target: { value: "users" } });
    fireEvent.click(submitBtn);
    expect(within(dialog).getByRole("alert").textContent).toBe(
      "Route path must begin with '/'",
    );

    // Raw control characters
    fireEvent.change(pathInput, { target: { value: "/users\x07admin" } });
    fireEvent.click(submitBtn);
    expect(within(dialog).getByRole("alert").textContent).toBe(
      "Route path contains control characters",
    );

    expect(api.routes.create).not.toHaveBeenCalled();
  });

  it("displays API 400 validation errors and network failures in CreateRouteDialog without closing", async () => {
    vi.mocked(api.routes.list).mockResolvedValueOnce([]);
    vi.mocked(api.routes.create)
      .mockRejectedValueOnce(
        new ApiError({
          status: 400,
          message: "Malformed percent-encoding in route path",
          isNetworkError: false,
        }),
      )
      .mockRejectedValueOnce(
        new ApiError({
          status: null,
          message: "Network request failed",
          isNetworkError: true,
        }),
      );

    render(
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "No routes yet" })).toBeDefined();
    });

    fireEvent.click(screen.getAllByRole("button", { name: "Add Route" })[0]);
    const dialog = screen.getByRole("dialog", { name: "Add Route" });

    fireEvent.change(within(dialog).getByLabelText(/Path/i), {
      target: { value: "/users/%ZZ" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add Route" }));

    await waitFor(() => {
      expect(within(dialog).getByRole("alert").textContent).toBe(
        "Malformed percent-encoding in route path",
      );
    });
    expect(screen.getByRole("dialog", { name: "Add Route" })).toBeDefined();

    fireEvent.click(within(dialog).getByRole("button", { name: "Add Route" }));
    await waitFor(() => {
      expect(within(dialog).getByRole("alert").textContent).toBe(
        "Network request failed",
      );
    });
    expect(screen.getByRole("dialog", { name: "Add Route" })).toBeDefined();
  });

  it("displays 409 duplicate-route conflict in EditRouteDialog and leaves existing route list unchanged", async () => {
    vi.mocked(api.routes.list).mockResolvedValueOnce([ROUTE_ONE, ROUTE_TWO]);
    vi.mocked(api.routes.update).mockRejectedValueOnce(
      new ApiError({
        status: 409,
        message: "Route already exists for this method and path",
        isNetworkError: false,
      }),
    );

    render(
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(
        within(screen.getByRole("table", { name: "Routes" })).getByText(
          "/users",
        ),
      ).toBeDefined();
    });

    const firstRow = within(screen.getByRole("table", { name: "Routes" }))
      .getByText("/users")
      .closest("tr") as HTMLElement;
    fireEvent.click(within(firstRow).getByRole("button", { name: /Edit route/i }));

    const dialog = screen.getByRole("dialog", { name: "Edit Route" });
    fireEvent.change(within(dialog).getByLabelText(/HTTP Method/i), {
      target: { value: "POST" },
    });
    fireEvent.change(within(dialog).getByLabelText(/Path/i), {
      target: { value: "/orders" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save Changes" }));

    await waitFor(() => {
      expect(within(dialog).getByRole("alert").textContent).toBe(
        "Route already exists for this method and path",
      );
    });

    const table = screen.getByRole("table", { name: "Routes" });
    expect(within(table).getByText("/users")).toBeDefined();
    expect(within(table).getByText("/orders")).toBeDefined();
  });

  it("displays API failure in DeleteRouteDialog and keeps the route in the list", async () => {
    vi.mocked(api.routes.list).mockResolvedValueOnce([ROUTE_ONE]);
    vi.mocked(api.routes.delete).mockRejectedValueOnce(
      new ApiError({
        status: 500,
        message: "Failed to delete route",
        isNetworkError: false,
      }),
    );

    render(
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(
        within(screen.getByRole("table", { name: "Routes" })).getByText(
          "/users",
        ),
      ).toBeDefined();
    });

    fireEvent.click(
      within(screen.getByRole("table", { name: "Routes" })).getByRole(
        "button",
        { name: /Delete route/i },
      ),
    );
    const dialog = screen.getByRole("dialog", { name: "Delete Route?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete Route" }));

    await waitFor(() => {
      expect(within(dialog).getByRole("alert").textContent).toBe(
        "Failed to delete route",
      );
    });

    expect(screen.getByRole("dialog", { name: "Delete Route?" })).toBeDefined();
    expect(
      within(screen.getByRole("table", { name: "Routes" })).getByText("/users"),
    ).toBeDefined();
  });

  it("ignores pending dialog mutation responses after switching endpoint targets", async () => {
    let resolveStaleCreate!: (route: Route) => void;
    let resolveStaleEdit!: (route: Route) => void;
    let resolveStaleDelete!: () => void;

    const projectTwoRoute: Route = {
      ...ENDPOINT_TWO_ROUTE,
      id: ENDPOINT_TWO_ROUTE.id,
      path: "/project-two-sessions",
    };

    vi.mocked(api.routes.list)
      .mockResolvedValueOnce([ROUTE_ONE])
      .mockResolvedValueOnce([ENDPOINT_TWO_ROUTE])
      .mockResolvedValueOnce([ROUTE_ONE])
      .mockResolvedValueOnce([ENDPOINT_TWO_ROUTE])
      .mockResolvedValueOnce([projectTwoRoute]);

    vi.mocked(api.routes.create).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveStaleCreate = resolve;
        }),
    );
    vi.mocked(api.routes.update).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveStaleEdit = resolve;
        }),
    );
    vi.mocked(api.routes.delete).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveStaleDelete = resolve;
        }),
    );

    const { rerender } = render(
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    await waitFor(() => {
      expect(
        within(screen.getByRole("table", { name: "Routes" })).getByText(
          "/users",
        ),
      ).toBeDefined();
    });

    // Pending create on Endpoint 1, then switch to Endpoint 2
    fireEvent.click(screen.getByRole("button", { name: "Add Route" }));
    const createDialog = screen.getByRole("dialog", { name: "Add Route" });
    fireEvent.change(within(createDialog).getByLabelText(/Path/i), {
      target: { value: "/stale-created" },
    });
    fireEvent.click(
      within(createDialog).getByRole("button", { name: "Add Route" }),
    );

    rerender(
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_TWO_ID}
      />,
    );
    await waitFor(() => {
      expect(
        within(screen.getByRole("table", { name: "Routes" })).getByText(
          "/sessions",
        ),
      ).toBeDefined();
    });

    resolveStaleCreate({
      ...ROUTE_ONE,
      id: "r-stale-create",
      path: "/stale-created",
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.queryByText("/stale-created")).toBeNull();
    expect(
      within(screen.getByRole("table", { name: "Routes" })).getByText(
        "/sessions",
      ),
    ).toBeDefined();

    // Switch back to Endpoint 1, start pending Edit, then switch to Endpoint 2
    rerender(
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );
    await waitFor(() => {
      expect(
        within(screen.getByRole("table", { name: "Routes" })).getByText(
          "/users",
        ),
      ).toBeDefined();
    });

    fireEvent.click(
      within(screen.getByRole("table", { name: "Routes" })).getByRole(
        "button",
        { name: /Edit route/i },
      ),
    );
    const editDialog = screen.getByRole("dialog", { name: "Edit Route" });
    fireEvent.change(within(editDialog).getByLabelText(/Path/i), {
      target: { value: "/stale-edited" },
    });
    fireEvent.click(
      within(editDialog).getByRole("button", { name: "Save Changes" }),
    );

    rerender(
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_TWO_ID}
      />,
    );
    await waitFor(() => {
      expect(
        within(screen.getByRole("table", { name: "Routes" })).getByText(
          "/sessions",
        ),
      ).toBeDefined();
    });

    resolveStaleEdit({
      ...ROUTE_ONE,
      path: "/stale-edited",
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.queryByText("/stale-edited")).toBeNull();
    expect(
      within(screen.getByRole("table", { name: "Routes" })).getByText(
        "/sessions",
      ),
    ).toBeDefined();

    // Test DeleteRouteDialog stale completion on target switch
    fireEvent.click(
      within(screen.getByRole("table", { name: "Routes" })).getByRole(
        "button",
        { name: /Delete route/i },
      ),
    );
    const deleteDialog = screen.getByRole("dialog", { name: "Delete Route?" });
    fireEvent.click(
      within(deleteDialog).getByRole("button", { name: "Delete Route" }),
    );

    rerender(
      <EndpointRoutesSection
        projectId={PROJECT_TWO_ID}
        endpointId={ENDPOINT_TWO_ID}
      />,
    );

    await waitFor(() => {
      expect(
        within(screen.getByRole("table", { name: "Routes" })).getByText(
          "/project-two-sessions",
        ),
      ).toBeDefined();
    });

    resolveStaleDelete();
    await Promise.resolve();
    await Promise.resolve();

    expect(
      within(screen.getByRole("table", { name: "Routes" })).getByText(
        "/project-two-sessions",
      ),
    ).toBeDefined();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("links each desktop table row to its route detail page without inline scenarios", async () => {
    vi.mocked(api.routes.list).mockResolvedValueOnce([ROUTE_ONE, ROUTE_TWO]);

    render(
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    const table = await waitFor(() =>
      screen.getByRole("table", { name: "Routes" }),
    );

    const rowOne = within(table)
      .getByText("/users")
      .closest("tr") as HTMLElement;
    const rowTwo = within(table)
      .getByText("/orders")
      .closest("tr") as HTMLElement;

    const linkOne = within(rowOne).getByRole("link", { name: "Scenarios" });
    const linkTwo = within(rowTwo).getByRole("link", { name: "Scenarios" });

    expect(linkOne.getAttribute("href")).toBe(
      `/endpoints/${ENDPOINT_ONE_ID}/routes/${ROUTE_ONE.id}`,
    );
    expect(linkTwo.getAttribute("href")).toBe(
      `/endpoints/${ENDPOINT_ONE_ID}/routes/${ROUTE_TWO.id}`,
    );

    // The old inline scenarios panel is gone and no scenario request is made.
    expect(screen.queryByRole("heading", { name: "Scenarios for" })).toBeNull();
    expect(screen.queryByText("Loading scenarios...")).toBeNull();
    expect(api.scenarios.list).not.toHaveBeenCalled();
  });

  it("links each mobile card to its route detail page and keeps the first-row layout", async () => {
    vi.mocked(api.routes.list).mockResolvedValueOnce([ROUTE_ONE, ROUTE_TWO]);

    render(
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    const mobileList = await waitFor(() =>
      screen.getByRole("list", { name: "Routes cards" }),
    );
    const cards = within(mobileList).getAllByRole("listitem");
    const cardOne = cards[0];
    const cardTwo = cards[1];

    const linkOne = within(cardOne).getByRole("link", { name: "Scenarios" });
    const linkTwo = within(cardTwo).getByRole("link", { name: "Scenarios" });

    expect(linkOne.getAttribute("href")).toBe(
      `/endpoints/${ENDPOINT_ONE_ID}/routes/${ROUTE_ONE.id}`,
    );
    expect(linkTwo.getAttribute("href")).toBe(
      `/endpoints/${ENDPOINT_ONE_ID}/routes/${ROUTE_TWO.id}`,
    );

    // Scenarios sits in the same two-column first row as Enable/Disable.
    const firstRow = linkOne.parentElement as HTMLElement;
    expect(firstRow.className).toContain("grid-cols-2");
    expect(within(firstRow).getByRole("button", { name: "Disable" })).toBeDefined();
    expect(linkOne.className).toContain("h-10");
    expect(linkOne.className).toContain("w-full");
    expect(linkOne.className).toContain("whitespace-nowrap");

    expect(screen.queryByRole("heading", { name: "Scenarios for" })).toBeNull();
    expect(api.scenarios.list).not.toHaveBeenCalled();
  });

  it("renders mobile route cards below sm and desktop table at sm+ from shared handlers", async () => {
    const longPath = "/v2/organizations/unbroken-route-path-segment/webhooks";
    vi.mocked(api.routes.list).mockResolvedValueOnce([
      { ...ROUTE_ONE, path: longPath },
    ]);

    render(
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    const mobileList = await waitFor(() =>
      screen.getByRole("list", { name: "Routes cards" }),
    );
    expect(mobileList.className).toContain("sm:hidden");

    const card = within(mobileList).getByRole("listitem");
    expect(within(card).getByText("GET")).toBeDefined();
    expect(within(card).getByText("Enabled")).toBeDefined();
    const cardPath = within(card).getByText(longPath);
    expect(cardPath.className).toContain("block");
    expect(cardPath.className).toContain("w-full");
    expect(cardPath.className).toContain("break-all");

    const scenariosLink = within(card).getByRole("link", { name: "Scenarios" });
    expect(scenariosLink.getAttribute("href")).toBe(
      `/endpoints/${ENDPOINT_ONE_ID}/routes/${ROUTE_ONE.id}`,
    );
    const cardButtons = within(card).getAllByRole("button");
    expect(cardButtons.length).toBe(3);
    expect(cardButtons[0]?.getAttribute("aria-label")).toBe("Disable");
    expect(cardButtons[1]?.getAttribute("aria-label")).toMatch(/Edit route/i);
    expect(cardButtons[2]?.getAttribute("aria-label")).toMatch(/Delete route/i);
    expect(cardButtons[1]?.textContent).toMatch(/Edit route/i);
    expect(cardButtons[2]?.textContent).toMatch(/Delete route/i);
    const actionGrid = scenariosLink.parentElement as HTMLElement;
    expect(actionGrid.className).toContain("grid-cols-2");
    expect(actionGrid.className).toContain("gap-2");
    // A dedicated action block below a divider, with one row for the route
    // state and one row for the destructive and edit actions.
    const actionBlock = actionGrid.parentElement as HTMLElement;
    expect(actionBlock.className).toContain("border-t");
    expect(actionBlock.className).toContain("space-y-2");
    expect(cardButtons[1]?.parentElement).not.toBe(actionGrid);
    expect(cardButtons[1]?.parentElement).toBe(cardButtons[2]?.parentElement);
    for (const btn of [...cardButtons, scenariosLink]) {
      expect(btn.className).toContain("h-10");
      expect(btn.className).toContain("w-full");
      expect(btn.className).toContain("whitespace-nowrap");
    }
    // Delete is destructive at rest, not only on hover, so touch users see it.
    expect(cardButtons[2]?.className).toContain("text-destructive");
    expect(cardButtons[2]?.className).toContain("border-destructive-border");
    expect(cardButtons[2]?.className).toContain("hover:bg-destructive-bg");
    expect(cardButtons[1]?.className).toContain("text-muted-foreground");
    // Disable keeps its warning tone and name on mobile.
    expect(cardButtons[0]?.className).toContain("border-warning-border");
    expect(cardButtons[0]?.className).toContain("text-warning");
    expect(cardButtons[0]?.getAttribute("aria-label")).toBe("Disable");

    const table = screen.getByRole("table", { name: "Routes" });
    const desktopWrapper = table.parentElement as HTMLElement;
    expect(desktopWrapper.className).toContain("hidden");
    expect(desktopWrapper.className).toContain("sm:block");
    expect(desktopWrapper.className).toContain("shadowapi-scrollbar");
    expect(desktopWrapper.className).toContain("overflow-x-auto");
    expect(table.className).not.toContain("min-w-[600px]");

    const headers = within(table).getAllByRole("columnheader");
    expect(headers.map((h) => h.textContent)).toEqual([
      "Method",
      "Path",
      "Status",
      "Actions",
    ]);
    for (const h of headers) {
      expect(h.className).not.toContain("hidden");
    }

    const addRouteBtn = screen.getByRole("button", { name: "Add Route" });
    expect(addRouteBtn.className).toContain("h-10");
    expect(addRouteBtn.className).toContain("sm:h-8");
  });

  it("links scenarios and keeps Disable, Edit, and Delete handlers accurate from mobile route cards", async () => {
    const toggledRoute: Route = { ...ROUTE_ONE, isEnabled: false };
    vi.mocked(api.routes.list).mockResolvedValueOnce([ROUTE_ONE]);
    vi.mocked(api.routes.update).mockResolvedValueOnce(toggledRoute);

    render(
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    const mobileList = await waitFor(() =>
      screen.getByRole("list", { name: "Routes cards" }),
    );
    const card = within(mobileList).getByRole("listitem");

    const scenariosLink = within(card).getByRole("link", { name: "Scenarios" });
    expect(scenariosLink.getAttribute("href")).toBe(
      `/endpoints/${ENDPOINT_ONE_ID}/routes/${ROUTE_ONE.id}`,
    );
    expect(api.scenarios.list).not.toHaveBeenCalled();

    fireEvent.click(within(card).getByRole("button", { name: "Disable" }));
    await waitFor(() => {
      expect(api.routes.update).toHaveBeenCalledWith(
        PROJECT_ONE_ID,
        ENDPOINT_ONE_ID,
        ROUTE_ONE.id,
        { isEnabled: false },
      );
    });
    await waitFor(() => {
      expect(within(card).getByRole("button", { name: "Enable" })).toBeDefined();
    });
    const enableBtn = within(card).getByRole("button", { name: "Enable" });
    expect(enableBtn.className).toContain("border-success-border");
    expect(enableBtn.className).toContain("text-success");

    fireEvent.click(within(card).getByRole("button", { name: /Edit route/i }));
    expect(screen.getByRole("dialog", { name: "Edit Route" })).toBeDefined();
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Edit Route" })).getByRole(
        "button",
        { name: "Cancel" },
      ),
    );

    fireEvent.click(within(card).getByRole("button", { name: /Delete route/i }));
    expect(screen.getByRole("dialog", { name: "Delete Route?" })).toBeDefined();
  });
});
