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

import { api, ApiError, type Route, type Scenario } from "../../../lib/api";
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
    vi.mocked(api.scenarios.list).mockResolvedValue([]);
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
        { name: "Edit" },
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
        { name: "Edit" },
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
    const disableBtn = within(firstRow).getByRole("button", { name: "Disable" });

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

    resolveToggle(disabledRoute);
    await waitFor(() => {
      expect(within(firstRow).getByText("Disabled")).toBeDefined();
    });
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
    fireEvent.click(within(firstRow).getByRole("button", { name: "Delete" }));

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
        { name: "Disable" },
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
    fireEvent.click(within(firstRow).getByRole("button", { name: "Edit" }));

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
        { name: "Delete" },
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
        { name: "Edit" },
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
        { name: "Delete" },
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

  it("selects a route to view scenarios, switches routes, keeps selection on create, and clears on delete or target switch", async () => {
    let resolveRouteOneScenarios!: (scenarios: Scenario[]) => void;

    vi.mocked(api.routes.list)
      .mockResolvedValueOnce([ROUTE_ONE, ROUTE_TWO])
      .mockResolvedValueOnce([ENDPOINT_TWO_ROUTE]);
    vi.mocked(api.routes.create).mockResolvedValueOnce({
      id: "r-new",
      endpointId: ENDPOINT_ONE_ID,
      method: "DELETE",
      path: "/cache",
      isEnabled: true,
      createdAt: "2026-12-06T00:00:00.000Z",
      updatedAt: "2026-12-06T00:00:00.000Z",
    });
    vi.mocked(api.routes.delete).mockResolvedValueOnce(undefined);

    vi.mocked(api.scenarios.list)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRouteOneScenarios = resolve;
          }),
      )
      .mockResolvedValueOnce([
        {
          id: "sc-2",
          routeId: ROUTE_TWO.id,
          name: "orders-default",
          isDefault: true,
          priority: null,
          statusCode: 200,
          responseBody: null,
          responseHeaders: null,
          delayMs: 0,
          failureType: null,
          createdAt: "2026-12-02T10:00:00.000Z",
          updatedAt: "2026-12-02T10:00:00.000Z",
          conditions: [],
        },
      ]);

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

    const routesTable = screen.getByRole("table", { name: "Routes" });

    // Click Scenarios on Route 1
    const rowOne = within(routesTable)
      .getByText("/users")
      .closest("tr") as HTMLElement;
    fireEvent.click(within(rowOne).getByRole("button", { name: "Scenarios" }));

    expect(
      screen.getByRole("heading", { name: "Scenarios for" }),
    ).toBeDefined();
    expect(screen.getByText("Loading scenarios...")).toBeDefined();

    // Switch to Route 2 while Route 1 scenarios are pending
    const rowTwo = within(routesTable)
      .getByText("/orders")
      .closest("tr") as HTMLElement;
    fireEvent.click(within(rowTwo).getByRole("button", { name: "Scenarios" }));

    await waitFor(() => {
      expect(screen.getByText("orders-default")).toBeDefined();
    });

    // Stale Route 1 scenarios must not overwrite Route 2
    resolveRouteOneScenarios([
      {
        id: "sc-1",
        routeId: ROUTE_ONE.id,
        name: "stale-users-default",
        isDefault: true,
        priority: null,
        statusCode: 200,
        responseBody: null,
        responseHeaders: null,
        delayMs: 0,
        failureType: null,
        createdAt: "2026-12-01T10:00:00.000Z",
        updatedAt: "2026-12-01T10:00:00.000Z",
        conditions: [],
      },
    ]);
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.queryByText("stale-users-default")).toBeNull();
    expect(screen.getByText("orders-default")).toBeDefined();

    // Creating a new route must NOT auto-select the new route
    fireEvent.click(screen.getByRole("button", { name: "Add Route" }));
    const createDialog = screen.getByRole("dialog", { name: "Add Route" });
    fireEvent.change(within(createDialog).getByLabelText(/Path/i), {
      target: { value: "/cache" },
    });
    fireEvent.click(within(createDialog).getByRole("button", { name: "Add Route" }));

    await waitFor(() => {
      expect(
        within(screen.getByRole("table", { name: "Routes" })).getByText(
          "/cache",
        ),
      ).toBeDefined();
    });
    expect(screen.getByText("orders-default")).toBeDefined();

    // Deleting the selected route hides the scenario section
    fireEvent.click(within(rowTwo).getByRole("button", { name: "Delete" }));
    const deleteDialog = screen.getByRole("dialog", { name: "Delete Route?" });
    fireEvent.click(within(deleteDialog).getByRole("button", { name: "Delete Route" }));

    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: "Scenarios for" })).toBeNull();
    });

    // Re-select Route 1, then switch endpoint -> selection clears
    fireEvent.click(within(rowOne).getByRole("button", { name: "Scenarios" }));
    expect(screen.getByRole("heading", { name: "Scenarios for" })).toBeDefined();

    rerender(
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_TWO_ID}
      />,
    );
    expect(screen.queryByRole("heading", { name: "Scenarios for" })).toBeNull();
  });

  it("immediately hides previous route scenarios and shows loading while switching to another route", async () => {
    let resolveRouteTwoScenarios!: (scenarios: Scenario[]) => void;

    vi.mocked(api.routes.list).mockResolvedValueOnce([ROUTE_ONE, ROUTE_TWO]);
    vi.mocked(api.scenarios.list)
      .mockResolvedValueOnce([
        {
          id: "sc-r1",
          routeId: ROUTE_ONE.id,
          name: "users-default",
          isDefault: true,
          priority: null,
          statusCode: 200,
          responseBody: null,
          responseHeaders: null,
          delayMs: 0,
          failureType: null,
          createdAt: "2026-12-01T10:00:00.000Z",
          updatedAt: "2026-12-01T10:00:00.000Z",
          conditions: [],
        },
      ])
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRouteTwoScenarios = resolve;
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

    const routesTable = screen.getByRole("table", { name: "Routes" });
    const rowOne = within(routesTable)
      .getByText("/users")
      .closest("tr") as HTMLElement;
    fireEvent.click(within(rowOne).getByRole("button", { name: "Scenarios" }));

    await waitFor(() => {
      expect(screen.getByText("users-default")).toBeDefined();
    });

    // Select Route 2 while its request stays pending
    const rowTwo = within(routesTable)
      .getByText("/orders")
      .closest("tr") as HTMLElement;
    fireEvent.click(within(rowTwo).getByRole("button", { name: "Scenarios" }));

    expect(screen.queryByText("users-default")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Loading scenarios...");

    resolveRouteTwoScenarios([
      {
        id: "sc-r2",
        routeId: ROUTE_TWO.id,
        name: "orders-default",
        isDefault: true,
        priority: null,
        statusCode: 201,
        responseBody: null,
        responseHeaders: null,
        delayMs: 0,
        failureType: null,
        createdAt: "2026-12-02T10:00:00.000Z",
        updatedAt: "2026-12-02T10:00:00.000Z",
        conditions: [],
      },
    ]);

    await waitFor(() => {
      expect(screen.getByText("orders-default")).toBeDefined();
    });
    expect(screen.queryByText("users-default")).toBeNull();
  });

  it("hides scenario section immediately and ignores late scenario resolution when selected route is deleted", async () => {
    let resolvePendingScenarios!: (scenarios: Scenario[]) => void;

    vi.mocked(api.routes.list).mockResolvedValueOnce([ROUTE_ONE, ROUTE_TWO]);
    vi.mocked(api.routes.delete).mockResolvedValueOnce(undefined);
    vi.mocked(api.scenarios.list).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePendingScenarios = resolve;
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

    const rowOne = within(screen.getByRole("table", { name: "Routes" }))
      .getByText("/users")
      .closest("tr") as HTMLElement;
    fireEvent.click(within(rowOne).getByRole("button", { name: "Scenarios" }));
    expect(screen.getByRole("status").textContent).toBe("Loading scenarios...");

    fireEvent.click(within(rowOne).getByRole("button", { name: "Delete" }));
    const deleteDialog = screen.getByRole("dialog", { name: "Delete Route?" });
    fireEvent.click(within(deleteDialog).getByRole("button", { name: "Delete Route" }));

    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: "Scenarios for" })).toBeNull();
    });

    resolvePendingScenarios([
      {
        id: "sc-deleted-route",
        routeId: ROUTE_ONE.id,
        name: "deleted-route-default",
        isDefault: true,
        priority: null,
        statusCode: 200,
        responseBody: null,
        responseHeaders: null,
        delayMs: 0,
        failureType: null,
        createdAt: "2026-12-01T10:00:00.000Z",
        updatedAt: "2026-12-01T10:00:00.000Z",
        conditions: [],
      },
    ]);
    await Promise.resolve();
    await Promise.resolve();

    expect(screen.queryByRole("heading", { name: "Scenarios for" })).toBeNull();
    expect(screen.queryByText("deleted-route-default")).toBeNull();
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

    const cardButtons = within(card).getAllByRole("button");
    expect(cardButtons.map((b) => b.textContent)).toEqual([
      "Scenarios",
      "Disable",
      "Edit",
      "Delete",
    ]);
    const actionGrid = cardButtons[0]?.parentElement as HTMLElement;
    expect(actionGrid.className).toContain("grid-cols-2");
    expect(actionGrid.className).toContain("gap-2");
    for (const btn of cardButtons) {
      expect(btn.className).toContain("h-10");
      expect(btn.className).toContain("w-full");
      expect(btn.className).toContain("whitespace-nowrap");
    }
    expect(cardButtons[3]?.className).toContain("text-error");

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

  it("invokes Scenarios, Disable, Edit, and Delete handlers accurately from mobile route cards", async () => {
    const toggledRoute: Route = { ...ROUTE_ONE, isEnabled: false };
    vi.mocked(api.routes.list).mockResolvedValueOnce([ROUTE_ONE]);
    vi.mocked(api.routes.update).mockResolvedValueOnce(toggledRoute);
    vi.mocked(api.scenarios.list).mockResolvedValueOnce([]);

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

    fireEvent.click(within(card).getByRole("button", { name: "Scenarios" }));
    await waitFor(() => {
      expect(api.scenarios.list).toHaveBeenCalledWith(
        PROJECT_ONE_ID,
        ENDPOINT_ONE_ID,
        ROUTE_ONE.id,
        { signal: expect.any(AbortSignal) },
      );
    });
    expect(
      within(card)
        .getByRole("button", { name: "Scenarios" })
        .getAttribute("aria-pressed"),
    ).toBe("true");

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

    fireEvent.click(within(card).getByRole("button", { name: "Edit" }));
    expect(screen.getByRole("dialog", { name: "Edit Route" })).toBeDefined();
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Edit Route" })).getByRole(
        "button",
        { name: "Cancel" },
      ),
    );

    fireEvent.click(within(card).getByRole("button", { name: "Delete" }));
    expect(screen.getByRole("dialog", { name: "Delete Route?" })).toBeDefined();
  });
});
