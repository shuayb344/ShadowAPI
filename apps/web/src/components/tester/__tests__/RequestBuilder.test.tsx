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

import { api, ApiError, type Endpoint, type Project } from "../../../lib/api";
import { useProjectContext } from "../../shell/ProjectProvider";
import { RequestBuilder } from "../RequestBuilder";

vi.mock("../../shell/ProjectProvider", () => ({
  useProjectContext: vi.fn(),
}));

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
        list: vi.fn(),
      },
      testMock: {
        ...actual.api.testMock,
        execute: vi.fn(),
      },
    },
  };
});

const PROJECT_ONE: Project = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Payments Sandbox",
  ownerId: "user_1",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

const PROJECT_TWO: Project = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Orders Sandbox",
  ownerId: "user_1",
  createdAt: "2026-12-02T00:00:00.000Z",
  updatedAt: "2026-12-02T00:00:00.000Z",
};

const ENABLED_ENDPOINT: Endpoint = {
  id: "33333333-3333-4333-8333-333333333333",
  projectId: PROJECT_ONE.id,
  name: "Checkout API",
  publicId: "ep_checkout123456",
  isEnabled: true,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
};

const DISABLED_ENDPOINT: Endpoint = {
  id: "44444444-4444-4444-8444-444444444444",
  projectId: PROJECT_ONE.id,
  name: "Legacy Billing",
  publicId: "ep_legacy9876543",
  isEnabled: false,
  createdAt: "2026-12-01T09:00:00.000Z",
  updatedAt: "2026-12-01T09:00:00.000Z",
};

const PROJECT_TWO_ENDPOINT: Endpoint = {
  id: "55555555-5555-4555-8555-555555555555",
  projectId: PROJECT_TWO.id,
  name: "Orders Stream",
  publicId: "ep_orders1234567",
  isEnabled: true,
  createdAt: "2026-12-02T10:00:00.000Z",
  updatedAt: "2026-12-02T10:00:00.000Z",
};

function mockProjectContextState(
  overrides: Partial<ReturnType<typeof useProjectContext>> = {},
) {
  const refreshProjects = vi.fn().mockResolvedValue(undefined);
  vi.mocked(useProjectContext).mockReturnValue({
    projects: [PROJECT_ONE, PROJECT_TWO],
    activeProject: PROJECT_ONE,
    activeProjectId: PROJECT_ONE.id,
    setActiveProjectId: vi.fn(),
    isLoading: false,
    error: null,
    refreshProjects,
    createProject: vi.fn(),
    renameProject: vi.fn(),
    deleteProject: vi.fn(),
    ...overrides,
  });
  return { refreshProjects };
}

describe("RequestBuilder", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("loads active project endpoints, allows selecting enabled/disabled endpoints, and displays name, public ID, and status", async () => {
    mockProjectContextState();
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([
      ENABLED_ENDPOINT,
      DISABLED_ENDPOINT,
    ]);

    render(<RequestBuilder />);

    expect(screen.getByRole("status").textContent).toBe("Loading endpoints...");

    await waitFor(() => {
      expect(screen.getByLabelText("Endpoint")).toBeDefined();
    });

    expect(api.endpoints.list).toHaveBeenCalledTimes(1);
    expect(api.endpoints.list).toHaveBeenCalledWith(
      PROJECT_ONE.id,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    const details = screen.getByLabelText("Selected endpoint details");
    expect(within(details).getByText("Checkout API")).toBeDefined();
    expect(within(details).getByText("ep_checkout123456")).toBeDefined();
    expect(within(details).getByText("Enabled")).toBeDefined();

    // Switch selection to disabled endpoint
    fireEvent.click(screen.getByLabelText("Endpoint"));
    fireEvent.click(
      screen.getByRole("option", { name: /Legacy Billing/i }),
    );

    expect(within(details).getByText("Legacy Billing")).toBeDefined();
    expect(within(details).getByText("ep_legacy9876543")).toBeDefined();
    expect(within(details).getByText("Disabled")).toBeDefined();
  });

  it("supports all 7 HTTP methods and disables Request Body for GET and HEAD only", async () => {
    mockProjectContextState();
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([ENABLED_ENDPOINT]);

    render(<RequestBuilder />);

    await waitFor(() => {
      expect(screen.getByLabelText("Method")).toBeDefined();
    });

    const methodSelect = screen.getByLabelText("Method");
    fireEvent.click(methodSelect);
    const optionValues = screen
      .getAllByRole("option")
      .map((o) => o.getAttribute("data-value"));
    expect(optionValues).toEqual([
      "GET",
      "POST",
      "PUT",
      "PATCH",
      "DELETE",
      "HEAD",
      "OPTIONS",
    ]);
    fireEvent.click(methodSelect);

    const bodyTextarea = screen.getByLabelText("Request Body") as HTMLTextAreaElement;
    expect(bodyTextarea.disabled).toBe(true);

    for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"] as const) {
      fireEvent.click(methodSelect);
      fireEvent.click(screen.getByRole("option", { name: method }));
      expect(bodyTextarea.disabled).toBe(false);
    }

    fireEvent.click(methodSelect);
    fireEvent.click(screen.getByRole("option", { name: "HEAD" }));
    expect(bodyTextarea.disabled).toBe(true);
  });

  it("builds and validates repeatable query rows, custom header rows, body, and stripped forbidden headers without executing requests", async () => {
    mockProjectContextState();
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([ENABLED_ENDPOINT]);
    const onBuildValidRequest = vi.fn();

    render(<RequestBuilder onBuildValidRequest={onBuildValidRequest} />);

    await waitFor(() => {
      expect(screen.getByLabelText("Path")).toBeDefined();
    });

    fireEvent.click(screen.getByLabelText("Method"));
    fireEvent.click(screen.getByRole("option", { name: "POST" }));
    fireEvent.change(screen.getByLabelText("Path"), {
      target: { value: "orders//items/" },
    });

    // Add repeatable query params
    fireEvent.click(screen.getByRole("button", { name: "Add Query Param" }));
    fireEvent.click(screen.getByRole("button", { name: "Add Query Param" }));
    fireEvent.click(screen.getByRole("button", { name: "Add Query Param" }));
    fireEvent.change(screen.getByLabelText("Query param 1 key"), {
      target: { value: "tag" },
    });
    fireEvent.change(screen.getByLabelText("Query param 1 value"), {
      target: { value: "alpha" },
    });
    fireEvent.change(screen.getByLabelText("Query param 2 key"), {
      target: { value: "tag" },
    });
    fireEvent.change(screen.getByLabelText("Query param 2 value"), {
      target: { value: "beta" },
    });
    fireEvent.change(screen.getByLabelText("Query param 3 key"), {
      target: { value: "removeMe" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Remove query param 3" }));

    // Add custom headers including restricted Cookie header
    fireEvent.click(screen.getByRole("button", { name: "Add Header" }));
    fireEvent.click(screen.getByRole("button", { name: "Add Header" }));
    fireEvent.change(screen.getByLabelText("Header 1 name"), {
      target: { value: "Cookie" },
    });
    fireEvent.change(screen.getByLabelText("Header 1 value"), {
      target: { value: "sid=123" },
    });
    fireEvent.change(screen.getByLabelText("Header 2 name"), {
      target: { value: "X-API-Key" },
    });
    fireEvent.change(screen.getByLabelText("Header 2 value"), {
      target: { value: "sh_live_key" },
    });

    fireEvent.change(screen.getByLabelText("Request Body"), {
      target: { value: '{"amount":42}' },
    });

    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(onBuildValidRequest).toHaveBeenCalledTimes(1);
    expect(onBuildValidRequest).toHaveBeenCalledWith(
      {
        projectId: PROJECT_ONE.id,
        endpointId: ENABLED_ENDPOINT.id,
        path: "/orders/items",
        method: "POST",
        query: { tag: ["alpha", "beta"] },
        headers: { "x-api-key": "sh_live_key" },
        body: '{"amount":42}',
      },
      {
        endpoint: ENABLED_ENDPOINT,
        strippedForbiddenHeaders: ["cookie"],
      },
    );

    expect(screen.getByRole("status").textContent).toContain("cookie");
    expect(api.testMock.execute).not.toHaveBeenCalled();
  });

  it("surfaces validation errors from validateAndBuildTestMockRequest and omits stale POST body when switched back to GET", async () => {
    mockProjectContextState();
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([ENABLED_ENDPOINT]);
    const onBuildValidRequest = vi.fn();

    render(<RequestBuilder onBuildValidRequest={onBuildValidRequest} />);

    await waitFor(() => {
      expect(screen.getByLabelText("Path")).toBeDefined();
    });

    // Invalid traversal path triggers client validation error
    fireEvent.change(screen.getByLabelText("Path"), {
      target: { value: "/../secret" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(screen.getByRole("alert").textContent).toContain("traversal");
    expect(onBuildValidRequest).not.toHaveBeenCalled();

    // Type body under POST, then switch back to GET -> body is disabled and excluded
    fireEvent.change(screen.getByLabelText("Path"), {
      target: { value: "/valid" },
    });
    fireEvent.click(screen.getByLabelText("Method"));
    fireEvent.click(screen.getByRole("option", { name: "POST" }));
    fireEvent.change(screen.getByLabelText("Request Body"), {
      target: { value: '{"draft":true}' },
    });
    fireEvent.click(screen.getByLabelText("Method"));
    fireEvent.click(screen.getByRole("option", { name: "GET" }));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(screen.queryByRole("alert")).toBeNull();
    expect(onBuildValidRequest).toHaveBeenCalledTimes(1);
    expect(onBuildValidRequest.mock.calls[0]?.[0]).toEqual({
      projectId: PROJECT_ONE.id,
      endpointId: ENABLED_ENDPOINT.id,
      path: "/valid",
      method: "GET",
    });
  });

  it("renders Send and Cancel controls properly when idle and executing", async () => {
    mockProjectContextState();
    vi.mocked(api.endpoints.list).mockResolvedValue([ENABLED_ENDPOINT]);
    const onCancel = vi.fn();

    const { rerender } = render(
      <RequestBuilder isExecuting={false} onCancel={onCancel} />,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Send" })).toBeDefined();
    });

    const cancelButton = screen.getByRole("button", {
      name: "Cancel",
    }) as HTMLButtonElement;
    expect(cancelButton.disabled).toBe(true);

    rerender(<RequestBuilder isExecuting onCancel={onCancel} />);

    const sendingButton = screen.getByRole("button", {
      name: /Sending/i,
    }) as HTMLButtonElement;
    expect(sendingButton.disabled).toBe(true);
    expect(cancelButton.disabled).toBe(false);

    fireEvent.click(cancelButton);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("handles project loading/error/empty and endpoint loading/error/empty states with Retry", async () => {
    // 1. Project loading
    mockProjectContextState({
      projects: [],
      activeProject: null,
      activeProjectId: null,
      isLoading: true,
    });
    const { rerender } = render(<RequestBuilder />);
    expect(screen.getByRole("status").textContent).toBe("Loading projects...");
    expect(api.endpoints.list).not.toHaveBeenCalled();

    // 2. Project error + Retry
    const { refreshProjects } = mockProjectContextState({
      projects: [],
      activeProject: null,
      activeProjectId: null,
      error: "Failed to fetch projects",
    });
    rerender(<RequestBuilder />);
    expect(screen.getByRole("alert").textContent).toBe("Failed to fetch projects");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(refreshProjects).toHaveBeenCalledTimes(1);

    // 3. No projects empty state
    mockProjectContextState({
      projects: [],
      activeProject: null,
      activeProjectId: null,
    });
    rerender(<RequestBuilder onCreateProject={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "No projects yet" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Create Project" })).toBeDefined();

    // 4. Endpoint list error + Retry -> Empty endpoints
    mockProjectContextState();
    vi.mocked(api.endpoints.list)
      .mockRejectedValueOnce(
        new ApiError({ status: 500, message: "Endpoints service error" }),
      )
      .mockResolvedValueOnce([]);
    rerender(<RequestBuilder />);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe("Endpoints service error");
    });

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "No endpoints yet" })).toBeDefined();
    });
    expect(
      screen.getByRole("link", { name: "Manage Endpoints" }).getAttribute("href"),
    ).toBe("/endpoints");
  });

  it("aborts in-flight endpoint fetches on project switch without exposing stale endpoints", async () => {
    let resolveProjectOne!: (list: Endpoint[]) => void;
    let resolveProjectTwo!: (list: Endpoint[]) => void;
    let signalOne!: AbortSignal;

    mockProjectContextState({
      activeProject: PROJECT_ONE,
      activeProjectId: PROJECT_ONE.id,
    });

    vi.mocked(api.endpoints.list)
      .mockImplementationOnce((_pid, options) => {
        signalOne = options!.signal!;
        return new Promise((resolve) => {
          resolveProjectOne = resolve;
        });
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveProjectTwo = resolve;
          }),
      );

    const { rerender } = render(<RequestBuilder />);
    expect(screen.getByRole("status").textContent).toBe("Loading endpoints...");

    // Switch to Project 2 while Project 1 is still pending -> aborts Project 1
    mockProjectContextState({
      activeProject: PROJECT_TWO,
      activeProjectId: PROJECT_TWO.id,
    });
    rerender(<RequestBuilder />);

    expect(signalOne.aborted).toBe(true);
    expect(screen.getByRole("status").textContent).toBe("Loading endpoints...");

    // Out-of-order resolution from Project 1 must be ignored
    resolveProjectOne([ENABLED_ENDPOINT]);
    await Promise.resolve();
    expect(screen.queryByText("Checkout API")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Loading endpoints...");

    // Resolving Project 2 displays Project 2's endpoint
    resolveProjectTwo([PROJECT_TWO_ENDPOINT]);
    await waitFor(() => {
      expect(screen.getByText("Orders Stream")).toBeDefined();
    });
    expect(screen.getByText("ep_orders1234567")).toBeDefined();
    expect(screen.queryByText("Checkout API")).toBeNull();
  });

  it("gives Add Query Param, Add Header, Remove, Send, and Cancel comfortable single-line mobile touch targets while preserving desktop sizing", async () => {
    mockProjectContextState();
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([ENABLED_ENDPOINT]);

    render(<RequestBuilder />);

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Add Query Param" }),
      ).toBeDefined();
    });

    const addQueryBtn = screen.getByRole("button", { name: "Add Query Param" });
    const addHeaderBtn = screen.getByRole("button", { name: "Add Header" });

    for (const btn of [addQueryBtn, addHeaderBtn]) {
      expect(btn.className).toContain("h-10");
      expect(btn.className).toContain("w-full");
      expect(btn.className).toContain("px-4");
      expect(btn.className).toContain("whitespace-nowrap");
      expect(btn.className).toContain("sm:h-8");
      expect(btn.className).toContain("sm:w-auto");
      expect(btn.className).toContain("sm:px-3");
      expect(btn.parentElement?.className).toContain("flex-col");
      expect(btn.parentElement?.className).toContain("sm:flex-row");
    }

    fireEvent.click(addQueryBtn);
    fireEvent.click(addHeaderBtn);

    const removeQueryBtn = screen.getByRole("button", {
      name: "Remove query param 1",
    });
    const removeHeaderBtn = screen.getByRole("button", {
      name: "Remove header 1",
    });
    for (const btn of [removeQueryBtn, removeHeaderBtn]) {
      expect(btn.className).toContain("h-10");
      expect(btn.className).toContain("w-full");
      expect(btn.className).toContain("whitespace-nowrap");
      expect(btn.className).toContain("sm:h-8");
      expect(btn.className).toContain("sm:w-auto");
    }

    const sendBtn = screen.getByRole("button", { name: "Send" });
    expect(sendBtn.className).toContain("h-11");
    expect(sendBtn.className).toContain("w-full");
    expect(sendBtn.className).toContain("px-5");
    expect(sendBtn.className).toContain("whitespace-nowrap");
    expect(sendBtn.className).toContain("sm:h-9");
    expect(sendBtn.className).toContain("sm:w-auto");
    expect(sendBtn.className).toContain("sm:px-4");

    const cancelBtn = screen.getByRole("button", { name: "Cancel" });
    expect(cancelBtn.className).toContain("h-10");
    expect(cancelBtn.className).toContain("w-full");
    expect(cancelBtn.className).toContain("px-4");
    expect(cancelBtn.className).toContain("whitespace-nowrap");
    expect(cancelBtn.className).toContain("sm:h-9");
    expect(cancelBtn.className).toContain("sm:w-auto");
    expect(sendBtn.parentElement?.className).toContain("flex-col");
    expect(sendBtn.parentElement?.className).toContain("sm:flex-row");
  });

  it("uses square panel surfaces, bg-surface-inset publicId chip, Alert notices, and secondary Manage Endpoints link", async () => {
    mockProjectContextState();
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([ENABLED_ENDPOINT]);

    const { unmount } = render(<RequestBuilder />);

    const heading = screen.getByRole("heading", {
      name: "Configure Mock Request",
    });
    expect(heading.className).toContain("type-section-title");
    expect(screen.queryByText(/01 Request Builder/)).toBeNull();

    const section = heading.closest("section") as HTMLElement;
    expect(section.className).not.toContain("clip-angular");

    await waitFor(() => {
      expect(screen.getByText(ENABLED_ENDPOINT.publicId)).toBeDefined();
    });

    const publicIdChip = screen.getByText(ENABLED_ENDPOINT.publicId);
    expect(publicIdChip.className).toContain("bg-surface-inset");
    expect(publicIdChip.className).not.toContain("bg-background");

    fireEvent.click(screen.getByRole("button", { name: "Add Header" }));
    fireEvent.change(screen.getByLabelText("Header 1 name"), {
      target: { value: "Cookie" },
    });
    fireEvent.change(screen.getByLabelText("Header 1 value"), {
      target: { value: "session=abc" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    const warningAlert = screen.getByRole("status");
    expect(warningAlert.className).toContain("border-warning-border");
    expect(warningAlert.className).toContain("bg-warning-bg");

    fireEvent.change(screen.getByLabelText("Path"), {
      target: { value: "/../bad" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    const errorAlert = screen.getByRole("alert");
    expect(errorAlert.className).toContain("border-error-border");
    expect(errorAlert.className).toContain("bg-error-bg");

    unmount();

    vi.mocked(api.endpoints.list).mockResolvedValueOnce([]);
    render(<RequestBuilder />);

    const manageLink = await screen.findByRole("link", {
      name: "Manage Endpoints",
    });
    expect(manageLink.className).toContain("bg-surface-elevated");
    expect(manageLink.className).toContain("hover:bg-surface-hover");
    expect(manageLink.className).not.toContain("hover:border-primary");
  });

  it("focuses and scrolls the validation alert on failed submit and uses mobile-safe input sizes and touch targets", async () => {
    mockProjectContextState();
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([ENABLED_ENDPOINT]);

    render(<RequestBuilder />);

    await waitFor(() => {
      expect(screen.getByText(ENABLED_ENDPOINT.publicId)).toBeDefined();
    });

    const section = screen
      .getByRole("heading", { name: "Configure Mock Request" })
      .closest("section") as HTMLElement;
    expect(section.className).toContain("p-4");
    expect(section.className).toContain("sm:p-5");

    const publicIdChip = screen.getByText(ENABLED_ENDPOINT.publicId);
    expect(publicIdChip.className).toContain("max-w-full");
    expect(publicIdChip.className).toContain("break-all");

    const endpointSelect = screen.getByLabelText("Endpoint");
    const methodSelect = screen.getByLabelText("Method");
    const pathInput = screen.getByLabelText("Path");
    const bodyTextarea = screen.getByLabelText("Request Body");

    expect(endpointSelect.className).toContain("text-base");
    expect(endpointSelect.className).toContain("sm:text-sm");
    expect(methodSelect.className).toContain("text-base");
    expect(methodSelect.className).toContain("sm:text-sm");
    expect(pathInput.className).toContain("text-base");
    expect(pathInput.className).toContain("sm:text-sm");
    expect(bodyTextarea.className).toContain("text-base");
    expect(bodyTextarea.className).toContain("sm:text-xs");

    fireEvent.click(screen.getByRole("button", { name: "Add Query Param" }));
    fireEvent.click(screen.getByRole("button", { name: "Add Header" }));

    const removeQueryBtn = screen.getByRole("button", {
      name: "Remove query param 1",
    });
    const removeHeaderBtn = screen.getByRole("button", {
      name: "Remove header 1",
    });
    expect(removeQueryBtn.className).toContain("h-10");
    expect(removeQueryBtn.className).toContain("sm:h-8");
    expect(removeHeaderBtn.className).toContain("h-10");
    expect(removeHeaderBtn.className).toContain("sm:h-8");

    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    fireEvent.change(pathInput, { target: { value: "/../bad" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    const alert = screen.getByRole("alert");
    const alertWrapper = alert.parentElement as HTMLElement;
    expect(alertWrapper.getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(alertWrapper);
    expect(scrollIntoViewMock).toHaveBeenCalledWith({ block: "nearest" });

    // Typing clears validation error without stealing focus away from the input
    pathInput.focus();
    fireEvent.change(pathInput, { target: { value: "/../still-bad" } });
    expect(document.activeElement).toBe(pathInput);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
