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

    fireEvent.click(within(dialog).getByLabelText(/HTTP Method/i));
    fireEvent.click(within(dialog).getByRole("option", { name: "POST" }));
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
        { name: "More actions for route /users" },
      ),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    const dialog = screen.getByRole("dialog", { name: "Edit Route" });

    fireEvent.click(within(dialog).getByLabelText(/HTTP Method/i));
    fireEvent.click(within(dialog).getByRole("option", { name: "PUT" }));
    fireEvent.change(within(dialog).getByLabelText(/Path/i), {
      target: { value: "/v2/users" },
    });
    fireEvent.click(within(dialog).getByLabelText(/Status/i));
    fireEvent.click(within(dialog).getByRole("option", { name: "Disabled" }));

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
        { name: "More actions for route /users" },
      ),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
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
    const menuTrigger = within(firstRow).getByRole("button", {
      name: "More actions for route /users",
    });

    // Failure preserves existing route list
    fireEvent.click(menuTrigger);
    fireEvent.click(screen.getByRole("menuitem", { name: "Disable" }));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe(
        "Failed to toggle route",
      );
    });
    expect(within(firstRow).getByText("Enabled")).toBeDefined();

    // Duplicate click lock while pending: trigger is disabled
    fireEvent.click(menuTrigger);
    fireEvent.click(screen.getByRole("menuitem", { name: "Disable" }));
    expect(api.routes.update).toHaveBeenCalledTimes(2);
    expect(within(firstRow).getByRole("status").textContent).toBe("Disabling...");
    expect(menuTrigger.hasAttribute("disabled")).toBe(true);

    resolveToggle(disabledRoute);
    await waitFor(() => {
      expect(within(firstRow).getByText("Disabled")).toBeDefined();
    });
    fireEvent.click(menuTrigger);
    expect(screen.getByRole("menuitem", { name: "Enable" })).toBeDefined();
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

    // Data rows with individual actions stay calm at rest without full-row hover.
    expect(firstRow.className).not.toContain("hover:bg-surface-hover");

    const menuTrigger = within(firstRow).getByRole("button", {
      name: "More actions for route /users",
    });
    fireEvent.click(menuTrigger);
    const deleteItem = screen.getByRole("menuitem", { name: "Delete" });
    expect(deleteItem.className).toContain("text-destructive");

    fireEvent.click(deleteItem);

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
        { name: "More actions for route /users" },
      ),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Disable" }));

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
    fireEvent.click(
      within(firstRow).getByRole("button", {
        name: "More actions for route /users",
      }),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));

    const dialog = screen.getByRole("dialog", { name: "Edit Route" });
    fireEvent.click(within(dialog).getByLabelText(/HTTP Method/i));
    fireEvent.click(within(dialog).getByRole("option", { name: "POST" }));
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
        { name: "More actions for route /users" },
      ),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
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
        { name: "More actions for route /users" },
      ),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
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
        { name: "More actions for route /sessions" },
      ),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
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

  it("renders a single cohesive workbench with two-band mobile rows and single-row lg+ layout", async () => {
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

    const table = await waitFor(() =>
      screen.getByRole("table", { name: "Routes" }),
    );
    expect(screen.queryByRole("list", { name: "Routes cards" })).toBeNull();

    const section = table.closest("section") as HTMLElement;
    expect(section.className).toContain("border-border");
    expect(section.className).toContain("bg-surface");
    expect(section.getAttribute("aria-labelledby")).toBe(
      "endpoint-routes-heading",
    );

    const row = within(table).getByText(longPath).closest("tr") as HTMLElement;
    expect(row.className).toContain("flex-col");
    expect(row.className).toContain("lg:grid");
    expect(row.className).toContain("lg:grid-cols-[minmax(0,1fr)_auto]");

    const pathEl = within(row).getByText(longPath);
    expect(pathEl.textContent).toBe(longPath);
    expect(pathEl.className).toContain("whitespace-normal");
    expect(pathEl.className).toContain("break-words");
    expect(pathEl.className).toContain("lg:truncate");
    expect(pathEl.className).not.toContain("break-all");
    expect(pathEl.getAttribute("title")).toBe(longPath);
    // Slash-boundary <wbr> opportunities let mobile wrap cleanly without mid-word breaks.
    expect(pathEl.querySelectorAll("wbr").length).toBe(
      longPath.split("/").length - 1,
    );

    // Method + path sit in a lightweight inline layout without an input-like outlined container.
    const methodAndPathWrapper = pathEl.parentElement as HTMLElement;
    expect(methodAndPathWrapper.className).not.toContain("border");
    expect(methodAndPathWrapper.className).not.toContain("bg-surface-inset");
    expect(methodAndPathWrapper.className).not.toContain("rounded-control");

    const scenariosLink = within(row).getByRole("link", { name: "Scenarios" });
    expect(scenariosLink.getAttribute("href")).toBe(
      `/endpoints/${ENDPOINT_ONE_ID}/routes/${ROUTE_ONE.id}`,
    );
    expect(scenariosLink.className).toContain("h-10");
    expect(scenariosLink.className).toContain("lg:h-8");

    const overflowTrigger = within(row).getByRole("button", {
      name: `More actions for route ${longPath}`,
    });
    expect(overflowTrigger.className).not.toContain("md:hidden");
    expect(overflowTrigger.className).toContain("h-10");
    expect(overflowTrigger.className).toContain("w-10");

    const addRouteBtn = screen.getByRole("button", { name: "Add Route" });
    expect(addRouteBtn.className).toContain("h-10");
    expect(addRouteBtn.className).toContain("lg:h-8");
  });

  it("exposes route toggle, edit, and delete actions inside the unified overflow menu without duplicate desktop actions", async () => {
    vi.mocked(api.routes.list).mockResolvedValueOnce([ROUTE_ONE]);
    vi.mocked(api.routes.update).mockResolvedValueOnce({
      ...ROUTE_ONE,
      isEnabled: false,
    });

    render(
      <EndpointRoutesSection
        projectId={PROJECT_ONE_ID}
        endpointId={ENDPOINT_ONE_ID}
      />,
    );

    const overflowTrigger = await screen.findByRole("button", {
      name: `More actions for route ${ROUTE_ONE.path}`,
    });
    expect(overflowTrigger.className).not.toContain("md:hidden");
    expect(overflowTrigger.className).toContain("h-10");
    expect(overflowTrigger.className).toContain("w-10");

    expect(
      screen.queryByRole("button", { name: `Edit route ${ROUTE_ONE.path}` }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: `Delete route ${ROUTE_ONE.path}` }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: `Disable route ${ROUTE_ONE.path}` }),
    ).toBeNull();

    fireEvent.click(overflowTrigger);
    expect(screen.getByRole("menuitem", { name: "Edit" })).toBeDefined();
    expect(screen.getByRole("menuitem", { name: "Delete" })).toBeDefined();

    fireEvent.click(screen.getByRole("menuitem", { name: "Disable" }));
    await waitFor(() => {
      expect(api.routes.update).toHaveBeenCalledWith(
        PROJECT_ONE_ID,
        ENDPOINT_ONE_ID,
        ROUTE_ONE.id,
        { isEnabled: false },
      );
    });

    fireEvent.click(overflowTrigger);
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(
      screen.getByRole("dialog", { name: "Delete Route?" }),
    ).toBeDefined();
  });
});
