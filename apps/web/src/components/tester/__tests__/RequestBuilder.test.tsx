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

import {
  api,
  ApiError,
  type Endpoint,
  type Project,
  type Route,
} from "../../../lib/api";
import { useProjectContext } from "../../shell/ProjectProvider";
import { RequestBuilder } from "../RequestBuilder";
import {
  REQUEST_TESTER_DRAFT_MAX_HEADER_ROWS,
  REQUEST_TESTER_DRAFT_MAX_PATH_LENGTH,
  REQUEST_TESTER_DRAFT_MAX_QUERY_ROWS,
  getRequestTesterDraftKey,
  loadRequestTesterDraft,
  saveRequestTesterDraft,
} from "../request-draft-storage";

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
      routes: {
        ...actual.api.routes,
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
    window.sessionStorage.clear();
    vi.mocked(api.routes.list).mockResolvedValue([]);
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

  it("saves and restores non-body request drafts across remounts without persisting request bodies", async () => {
    mockProjectContextState();
    vi.mocked(api.endpoints.list).mockResolvedValue([
      ENABLED_ENDPOINT,
      DISABLED_ENDPOINT,
    ]);
    const onBuildValidRequest = vi.fn();

    const { unmount } = render(
      <RequestBuilder onBuildValidRequest={onBuildValidRequest} />,
    );

    await waitFor(() => {
      expect(screen.getByLabelText("Endpoint")).toBeDefined();
    });

    // Select second endpoint, POST, custom path, query param, non-sensitive header, body
    fireEvent.click(screen.getByLabelText("Endpoint"));
    fireEvent.click(screen.getByRole("option", { name: /Legacy Billing/i }));

    fireEvent.click(screen.getByLabelText("Method"));
    fireEvent.click(screen.getByRole("option", { name: "POST" }));

    fireEvent.change(screen.getByLabelText("Path"), {
      target: { value: "/v2/invoices" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Add Query Param" }));
    fireEvent.change(screen.getByLabelText("Query param 1 key"), {
      target: { value: "status" },
    });
    fireEvent.change(screen.getByLabelText("Query param 1 value"), {
      target: { value: "paid" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Add Header" }));
    fireEvent.change(screen.getByLabelText("Header 1 name"), {
      target: { value: "X-Request-Id" },
    });
    fireEvent.change(screen.getByLabelText("Header 1 value"), {
      target: { value: "req_123" },
    });

    const liveSecretBody = '{"invoiceId":99,"apiSecret":"tok_live_secret"}';
    fireEvent.change(screen.getByLabelText("Request Body"), {
      target: { value: liveSecretBody },
    });

    // Live request body is still submitted unchanged
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onBuildValidRequest).toHaveBeenCalledTimes(1);
    expect(onBuildValidRequest.mock.calls[0]?.[0]?.body).toBe(liveSecretBody);

    // Verify persisted draft in sessionStorage omits body completely
    const rawStored = window.sessionStorage.getItem(
      getRequestTesterDraftKey(PROJECT_ONE.id),
    );
    expect(rawStored).not.toBeNull();
    expect(rawStored).not.toContain("tok_live_secret");
    expect(rawStored).not.toContain("invoiceId");
    expect(Object.prototype.hasOwnProperty.call(JSON.parse(rawStored!), "body")).toBe(false);

    const saved = loadRequestTesterDraft(PROJECT_ONE.id);
    expect(saved).toEqual({
      endpointId: DISABLED_ENDPOINT.id,
      method: "POST",
      path: "/v2/invoices",
      queryParams: [{ key: "status", value: "paid" }],
      headers: [{ key: "X-Request-Id", value: "req_123" }],
    });

    // Simulate page refresh / navigation remount -> body is initialized empty
    unmount();
    render(<RequestBuilder />);

    await waitFor(() => {
      expect(screen.getByLabelText("Endpoint")).toBeDefined();
    });

    const details = screen.getByLabelText("Selected endpoint details");
    expect(within(details).getByText("Legacy Billing")).toBeDefined();
    expect(screen.getByLabelText("Method").textContent).toContain("POST");
    expect((screen.getByLabelText("Path") as HTMLInputElement).value).toBe(
      "/v2/invoices",
    );
    expect(
      (screen.getByLabelText("Query param 1 key") as HTMLInputElement).value,
    ).toBe("status");
    expect(
      (screen.getByLabelText("Query param 1 value") as HTMLInputElement).value,
    ).toBe("paid");
    expect(
      (screen.getByLabelText("Header 1 name") as HTMLInputElement).value,
    ).toBe("X-Request-Id");
    expect(
      (screen.getByLabelText("Header 1 value") as HTMLInputElement).value,
    ).toBe("req_123");
    expect(
      (screen.getByLabelText("Request Body") as HTMLTextAreaElement).value,
    ).toBe("");
  });

  it("isolates drafts per project when switching projects", async () => {
    saveRequestTesterDraft(PROJECT_TWO.id, {
      endpointId: PROJECT_TWO_ENDPOINT.id,
      method: "PUT",
      path: "/orders/42",
      queryParams: [{ key: "expand", value: "items" }],
      headers: [{ key: "Content-Type", value: "application/json" }],
    });

    mockProjectContextState({
      activeProject: PROJECT_ONE,
      activeProjectId: PROJECT_ONE.id,
    });
    vi.mocked(api.endpoints.list)
      .mockResolvedValueOnce([ENABLED_ENDPOINT])
      .mockResolvedValueOnce([PROJECT_TWO_ENDPOINT]);

    const { rerender } = render(<RequestBuilder />);

    await waitFor(() => {
      expect(screen.getByLabelText("Path")).toBeDefined();
    });

    fireEvent.click(screen.getByLabelText("Method"));
    fireEvent.click(screen.getByRole("option", { name: "DELETE" }));
    fireEvent.change(screen.getByLabelText("Path"), {
      target: { value: "/payments/99" },
    });

    // Switch to Project 2 -> must restore Project 2 draft without overwriting it with Project 1 values
    mockProjectContextState({
      activeProject: PROJECT_TWO,
      activeProjectId: PROJECT_TWO.id,
    });
    rerender(<RequestBuilder />);

    await waitFor(() => {
      expect(screen.getByText("Orders Stream")).toBeDefined();
    });

    expect(screen.getByLabelText("Method").textContent).toContain("PUT");
    expect((screen.getByLabelText("Path") as HTMLInputElement).value).toBe(
      "/orders/42",
    );
    expect(
      (screen.getByLabelText("Query param 1 key") as HTMLInputElement).value,
    ).toBe("expand");
    expect(
      (screen.getByLabelText("Header 1 value") as HTMLInputElement).value,
    ).toBe("application/json");
    expect(
      (screen.getByLabelText("Request Body") as HTMLTextAreaElement).value,
    ).toBe("");

    // Project 1 draft remains intact
    expect(loadRequestTesterDraft(PROJECT_ONE.id)).toMatchObject({
      method: "DELETE",
      path: "/payments/99",
    });
  });

  it("allows an explicit preferredEndpointId URL parameter to override the saved endpoint", async () => {
    saveRequestTesterDraft(PROJECT_ONE.id, {
      endpointId: DISABLED_ENDPOINT.id,
      method: "PATCH",
      path: "/profile",
      queryParams: [{ key: "v", value: "2" }],
      headers: [{ key: "Accept", value: "application/json" }],
    });

    mockProjectContextState();
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([
      ENABLED_ENDPOINT,
      DISABLED_ENDPOINT,
    ]);

    render(<RequestBuilder preferredEndpointId={ENABLED_ENDPOINT.id} />);

    await waitFor(() => {
      expect(screen.getByLabelText("Selected endpoint details")).toBeDefined();
    });

    const details = screen.getByLabelText("Selected endpoint details");
    expect(within(details).getByText("Checkout API")).toBeDefined();
    expect(screen.getByLabelText("Method").textContent).toContain("PATCH");
    expect((screen.getByLabelText("Path") as HTMLInputElement).value).toBe(
      "/profile",
    );
    expect(
      (screen.getByLabelText("Request Body") as HTMLTextAreaElement).value,
    ).toBe("");
  });

  it("redacts sensitive header values in sessionStorage while preserving non-sensitive header values", async () => {
    mockProjectContextState();
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([ENABLED_ENDPOINT]);

    render(<RequestBuilder />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Add Header" })).toBeDefined();
    });

    const headersToTest = [
      { key: "Authorization", value: "Bearer secret_jwt", sensitive: true },
      { key: "X-API-Key", value: "sh_live_abc", sensitive: true },
      { key: "API-Key", value: "raw_key_123", sensitive: true },
      { key: "Cookie", value: "session=xyz", sensitive: true },
      { key: "Proxy-Authorization", value: "Basic abc", sensitive: true },
      { key: "X-CSRF-Token", value: "tok_999", sensitive: true },
      { key: "X-Webhook-Secret", value: "sec_888", sensitive: true },
      { key: "X-User-Password", value: "pw_777", sensitive: true },
      { key: "X-Service-Credential", value: "cred_666", sensitive: true },
      { key: "X-Custom-Auth", value: "auth_555", sensitive: true },
      { key: "Content-Type", value: "application/json", sensitive: false },
      { key: "X-Request-Id", value: "req_42", sensitive: false },
    ];

    for (let i = 0; i < headersToTest.length; i += 1) {
      fireEvent.click(screen.getByRole("button", { name: "Add Header" }));
      fireEvent.change(screen.getByLabelText(`Header ${i + 1} name`), {
        target: { value: headersToTest[i]!.key },
      });
      fireEvent.change(screen.getByLabelText(`Header ${i + 1} value`), {
        target: { value: headersToTest[i]!.value },
      });
    }

    const rawStored = window.sessionStorage.getItem(
      getRequestTesterDraftKey(PROJECT_ONE.id),
    );
    expect(rawStored).not.toBeNull();

    for (const h of headersToTest) {
      if (h.sensitive) {
        expect(rawStored).not.toContain(h.value);
      } else {
        expect(rawStored).toContain(h.value);
      }
    }

    const parsed = loadRequestTesterDraft(PROJECT_ONE.id);
    expect(parsed?.headers).toEqual(
      headersToTest.map((h) => ({
        key: h.key,
        value: h.sensitive ? "" : h.value,
      })),
    );
  });

  it("redacts sensitive query parameter values on save and raw load while preserving names, ordinary values, and live execution", async () => {
    mockProjectContextState();
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([ENABLED_ENDPOINT]);
    const onBuildValidRequest = vi.fn();

    render(<RequestBuilder onBuildValidRequest={onBuildValidRequest} />);

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Add Query Param" }),
      ).toBeDefined();
    });

    const queryParamsToTest = [
      { key: "Access_Token", value: "tok_abc_123", sensitive: true },
      { key: "client_secret", value: "sec_def_456", sensitive: true },
      { key: "password", value: "pw_ghi_789", sensitive: true },
      { key: "userCredential", value: "cred_jkl_012", sensitive: true },
      { key: "api_key", value: "key_mno_345", sensitive: true },
      { key: "apiKey", value: "key_pqr_678", sensitive: true },
      { key: "authCode", value: "auth_stu_901", sensitive: true },
      { key: "session_id", value: "sess_vwx_234", sensitive: true },
      { key: "page", value: "2", sensitive: false },
      { key: "status", value: "active", sensitive: false },
    ];

    for (let i = 0; i < queryParamsToTest.length; i += 1) {
      fireEvent.click(screen.getByRole("button", { name: "Add Query Param" }));
      fireEvent.change(screen.getByLabelText(`Query param ${i + 1} key`), {
        target: { value: queryParamsToTest[i]!.key },
      });
      fireEvent.change(screen.getByLabelText(`Query param ${i + 1} value`), {
        target: { value: queryParamsToTest[i]!.value },
      });
    }

    const rawStored = window.sessionStorage.getItem(
      getRequestTesterDraftKey(PROJECT_ONE.id),
    );
    expect(rawStored).not.toBeNull();

    for (const q of queryParamsToTest) {
      expect(rawStored).toContain(q.key);
      if (q.sensitive) {
        expect(rawStored).not.toContain(q.value);
      } else {
        expect(rawStored).toContain(q.value);
      }
    }

    const parsed = loadRequestTesterDraft(PROJECT_ONE.id);
    expect(parsed?.queryParams).toEqual(
      queryParamsToTest.map((q) => ({
        key: q.key,
        value: q.sensitive ? "" : q.value,
      })),
    );

    // Live form values and execution remain completely unredacted
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onBuildValidRequest).toHaveBeenCalledTimes(1);
    expect(onBuildValidRequest.mock.calls[0]?.[0]?.query).toEqual({
      Access_Token: "tok_abc_123",
      client_secret: "sec_def_456",
      password: "pw_ghi_789",
      userCredential: "cred_jkl_012",
      api_key: "key_mno_345",
      apiKey: "key_pqr_678",
      authCode: "auth_stu_901",
      session_id: "sess_vwx_234",
      page: "2",
      status: "active",
    });

    // Raw stored JSON with unredacted sensitive query params is also redacted on load
    window.sessionStorage.setItem(
      getRequestTesterDraftKey(PROJECT_ONE.id),
      JSON.stringify({
        endpointId: ENABLED_ENDPOINT.id,
        method: "GET",
        path: "/search",
        queryParams: [
          { key: "TOKEN", value: "raw_secret_token" },
          { key: "apikey", value: "raw_api_key" },
          { key: "filter", value: "open" },
        ],
        headers: [],
      }),
    );

    const loadedFromRaw = loadRequestTesterDraft(PROJECT_ONE.id);
    expect(loadedFromRaw?.queryParams).toEqual([
      { key: "TOKEN", value: "" },
      { key: "apikey", value: "" },
      { key: "filter", value: "open" },
    ]);
  });

  it("handles malformed stored JSON gracefully and falls back to defaults", async () => {
    window.sessionStorage.setItem(
      getRequestTesterDraftKey(PROJECT_ONE.id),
      "{not-valid-json",
    );

    mockProjectContextState();
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([ENABLED_ENDPOINT]);

    render(<RequestBuilder />);

    await waitFor(() => {
      expect(screen.getByLabelText("Path")).toBeDefined();
    });

    expect(screen.getByLabelText("Method").textContent).toContain("GET");
    expect((screen.getByLabelText("Path") as HTMLInputElement).value).toBe("/");
    expect((screen.getByLabelText("Request Body") as HTMLTextAreaElement).value).toBe("");
  });

  it("handles unavailable sessionStorage and storage exceptions gracefully", async () => {
    const getItemSpy = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new Error("SecurityError");
      });
    const setItemSpy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("QuotaExceededError");
      });
    const removeItemSpy = vi
      .spyOn(Storage.prototype, "removeItem")
      .mockImplementation(() => {
        throw new Error("SecurityError");
      });

    try {
      mockProjectContextState();
      vi.mocked(api.endpoints.list).mockResolvedValueOnce([ENABLED_ENDPOINT]);

      render(<RequestBuilder />);

      await waitFor(() => {
        expect(screen.getByLabelText("Path")).toBeDefined();
      });

      fireEvent.change(screen.getByLabelText("Path"), {
        target: { value: "/safe-fallback" },
      });
      expect((screen.getByLabelText("Path") as HTMLInputElement).value).toBe(
        "/safe-fallback",
      );

      fireEvent.click(screen.getByRole("button", { name: "Reset" }));
      expect((screen.getByLabelText("Path") as HTMLInputElement).value).toBe("/");
    } finally {
      getItemSpy.mockRestore();
      setItemSpy.mockRestore();
      removeItemSpy.mockRestore();
    }
  });

  it("resets form fields to defaults and clears only the current project's saved draft", async () => {
    saveRequestTesterDraft(PROJECT_ONE.id, {
      endpointId: DISABLED_ENDPOINT.id,
      method: "POST",
      path: "/custom",
      queryParams: [{ key: "a", value: "1" }],
      headers: [{ key: "X-Trace", value: "t1" }],
    });
    saveRequestTesterDraft(PROJECT_TWO.id, {
      endpointId: PROJECT_TWO_ENDPOINT.id,
      method: "PUT",
      path: "/other",
      queryParams: [],
      headers: [],
    });

    mockProjectContextState();
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([
      ENABLED_ENDPOINT,
      DISABLED_ENDPOINT,
    ]);

    render(<RequestBuilder />);

    await waitFor(() => {
      expect(screen.getByLabelText("Path")).toBeDefined();
    });

    expect((screen.getByLabelText("Path") as HTMLInputElement).value).toBe(
      "/custom",
    );

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));

    const details = screen.getByLabelText("Selected endpoint details");
    expect(within(details).getByText("Checkout API")).toBeDefined();
    expect(screen.getByLabelText("Method").textContent).toContain("GET");
    expect((screen.getByLabelText("Path") as HTMLInputElement).value).toBe("/");
    expect(screen.queryByLabelText("Query param 1 key")).toBeNull();
    expect(screen.queryByLabelText("Header 1 name")).toBeNull();
    expect(
      (screen.getByLabelText("Request Body") as HTMLTextAreaElement).value,
    ).toBe("");

    expect(
      window.sessionStorage.getItem(getRequestTesterDraftKey(PROJECT_ONE.id)),
    ).toBeNull();
    expect(
      window.sessionStorage.getItem(getRequestTesterDraftKey(PROJECT_TWO.id)),
    ).not.toBeNull();
  });

  it("enforces defensive persistence limits on save and load, strips any legacy body field, and preserves live form values", async () => {
    const largeLiveBody = "b".repeat(128 * 1024 + 1);
    const oversizedPath = "/" + "p".repeat(REQUEST_TESTER_DRAFT_MAX_PATH_LENGTH + 50);
    const manyQueryRows = Array.from({ length: 120 }, (_, i) => ({
      key: `q${i}`,
      value: `${i}`,
    }));
    const manyHeaderRows = Array.from({ length: 115 }, (_, i) => ({
      key: `X-Header-${i}`,
      value: `v${i}`,
    }));

    // 1. Save-time limits
    saveRequestTesterDraft(PROJECT_ONE.id, {
      endpointId: ENABLED_ENDPOINT.id,
      method: "POST",
      path: oversizedPath,
      queryParams: manyQueryRows,
      headers: manyHeaderRows,
    });

    const saved = loadRequestTesterDraft(PROJECT_ONE.id);
    expect(saved).not.toBeNull();
    expect(saved?.path.length).toBe(REQUEST_TESTER_DRAFT_MAX_PATH_LENGTH);
    expect(saved?.queryParams).toHaveLength(REQUEST_TESTER_DRAFT_MAX_QUERY_ROWS);
    expect(saved?.headers).toHaveLength(REQUEST_TESTER_DRAFT_MAX_HEADER_ROWS);
    expect("body" in saved!).toBe(false);

    // 2. Load-time limits and legacy body stripping when sessionStorage has raw oversized/legacy JSON
    window.sessionStorage.setItem(
      getRequestTesterDraftKey(PROJECT_ONE.id),
      JSON.stringify({
        endpointId: ENABLED_ENDPOINT.id,
        method: "POST",
        path: oversizedPath,
        queryParams: manyQueryRows,
        headers: manyHeaderRows,
        body: '{"legacy":"secret"}',
      }),
    );
    const loadedFromRaw = loadRequestTesterDraft(PROJECT_ONE.id);
    expect(loadedFromRaw?.path.length).toBe(REQUEST_TESTER_DRAFT_MAX_PATH_LENGTH);
    expect(loadedFromRaw?.queryParams).toHaveLength(
      REQUEST_TESTER_DRAFT_MAX_QUERY_ROWS,
    );
    expect(loadedFromRaw?.headers).toHaveLength(
      REQUEST_TESTER_DRAFT_MAX_HEADER_ROWS,
    );
    expect("body" in loadedFromRaw!).toBe(false);

    // 3. Live RequestBuilder form values are not truncated and execution receives full live body
    window.sessionStorage.clear();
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
      target: { value: "/valid-live" },
    });
    fireEvent.change(screen.getByLabelText("Request Body"), {
      target: { value: largeLiveBody },
    });

    expect(
      (screen.getByLabelText("Request Body") as HTMLTextAreaElement).value,
    ).toBe(largeLiveBody);
    const storedAfterBodyEdit = window.sessionStorage.getItem(
      getRequestTesterDraftKey(PROJECT_ONE.id),
    );
    expect(storedAfterBodyEdit).not.toBeNull();
    expect("body" in JSON.parse(storedAfterBodyEdit!)).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onBuildValidRequest).toHaveBeenCalledTimes(1);
    expect(onBuildValidRequest.mock.calls[0]?.[0]?.body).toBe(largeLiveBody);
  });

  it("links to the selected endpoint details page and matching route scenario editor when method and normalized path match", async () => {
    const matchingGetRoute: Route = {
      id: "66666666-6666-4666-8666-666666666666",
      endpointId: ENABLED_ENDPOINT.id,
      method: "GET",
      path: "/",
      isEnabled: true,
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-01T10:00:00.000Z",
    };
    const matchingPostRoute: Route = {
      id: "77777777-7777-4777-8777-777777777777",
      endpointId: ENABLED_ENDPOINT.id,
      method: "POST",
      path: "/orders/items",
      isEnabled: false,
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-01T10:00:00.000Z",
    };

    mockProjectContextState();
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([ENABLED_ENDPOINT]);
    vi.mocked(api.routes.list).mockResolvedValueOnce([
      matchingGetRoute,
      matchingPostRoute,
    ]);

    render(<RequestBuilder />);

    await waitFor(() => {
      expect(
        screen.getByRole("link", { name: "Edit Route & Scenarios" }),
      ).toBeDefined();
    });

    const details = screen.getByLabelText("Selected endpoint details");
    const endpointLink = within(details).getByRole("link", {
      name: "Endpoint Details",
    });
    expect(endpointLink.getAttribute("href")).toBe(
      `/endpoints/${ENABLED_ENDPOINT.id}`,
    );

    const routeLink = within(details).getByRole("link", {
      name: "Edit Route & Scenarios",
    });
    expect(routeLink.getAttribute("href")).toBe(
      `/endpoints/${ENABLED_ENDPOINT.id}/routes/${matchingGetRoute.id}`,
    );

    // Switch to POST orders//items/ -> normalizes to /orders/items and matches matchingPostRoute
    fireEvent.click(screen.getByLabelText("Method"));
    fireEvent.click(screen.getByRole("option", { name: "POST" }));
    fireEvent.change(screen.getByLabelText("Path"), {
      target: { value: "orders//items/" },
    });

    expect(
      within(details)
        .getByRole("link", { name: "Edit Route & Scenarios" })
        .getAttribute("href"),
    ).toBe(`/endpoints/${ENABLED_ENDPOINT.id}/routes/${matchingPostRoute.id}`);

    // Switch to unmatched path -> removes route link and shows graceful notice
    fireEvent.change(screen.getByLabelText("Path"), {
      target: { value: "/unmatched" },
    });

    expect(
      within(details).queryByRole("link", { name: "Edit Route & Scenarios" }),
    ).toBeNull();
    expect(details.textContent).toContain(
      "No matching route for POST /unmatched",
    );
    expect(
      within(details)
        .getByRole("link", { name: "Endpoint Details" })
        .getAttribute("href"),
    ).toBe(`/endpoints/${ENABLED_ENDPOINT.id}`);
  });

  it("handles route fetch failures gracefully while preserving endpoint details link and request sending", async () => {
    mockProjectContextState();
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([ENABLED_ENDPOINT]);
    vi.mocked(api.routes.list).mockRejectedValueOnce(
      new ApiError({ status: 500, message: "Routes unavailable" }),
    );
    const onBuildValidRequest = vi.fn();

    render(<RequestBuilder onBuildValidRequest={onBuildValidRequest} />);

    await waitFor(() => {
      expect(
        screen.getByRole("link", { name: "Endpoint Details" }),
      ).toBeDefined();
    });

    const details = screen.getByLabelText("Selected endpoint details");
    expect(
      within(details).queryByRole("link", { name: "Edit Route & Scenarios" }),
    ).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(onBuildValidRequest).toHaveBeenCalledTimes(1);
  });

  it("ignores routes belonging to a different endpoint when matching the current method and path", async () => {
    const foreignEndpointRoute: Route = {
      id: "88888888-8888-4888-8888-888888888888",
      endpointId: DISABLED_ENDPOINT.id,
      method: "GET",
      path: "/",
      isEnabled: true,
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-01T10:00:00.000Z",
    };

    mockProjectContextState();
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([
      ENABLED_ENDPOINT,
      DISABLED_ENDPOINT,
    ]);
    vi.mocked(api.routes.list).mockResolvedValueOnce([foreignEndpointRoute]);

    render(<RequestBuilder />);

    await waitFor(() => {
      expect(
        screen.getByRole("link", { name: "Endpoint Details" }),
      ).toBeDefined();
    });

    const details = screen.getByLabelText("Selected endpoint details");
    await waitFor(() => {
      expect(details.textContent).toContain("No matching route for GET /");
    });
    expect(
      within(details).queryByRole("link", { name: "Edit Route & Scenarios" }),
    ).toBeNull();
  });

  it("provides datalist autocomplete suggestions for common header names and values while allowing custom inputs", async () => {
    mockProjectContextState();
    vi.mocked(api.endpoints.list).mockResolvedValueOnce([ENABLED_ENDPOINT]);
    const onBuildValidRequest = vi.fn();

    render(<RequestBuilder onBuildValidRequest={onBuildValidRequest} />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Add Header" })).toBeDefined();
    });

    fireEvent.click(screen.getByRole("button", { name: "Add Header" }));

    const nameInput = screen.getByLabelText("Header 1 name") as HTMLInputElement;
    const valueInput = screen.getByLabelText("Header 1 value") as HTMLInputElement;

    const nameListId = nameInput.getAttribute("list");
    const valueListId = valueInput.getAttribute("list");
    expect(nameListId).toBeTruthy();
    expect(valueListId).toBeTruthy();

    const nameDatalist = document.getElementById(nameListId!);
    const valueDatalist = document.getElementById(valueListId!);
    expect(nameDatalist?.tagName).toBe("DATALIST");
    expect(valueDatalist?.tagName).toBe("DATALIST");

    const suggestedNames = Array.from(
      nameDatalist!.querySelectorAll("option"),
    ).map((opt) => opt.getAttribute("value"));
    expect(suggestedNames).toEqual([
      "Content-Type",
      "Accept",
      "Authorization",
      "X-API-Key",
      "X-Request-ID",
      "Cache-Control",
      "If-None-Match",
      "User-Agent",
      "Origin",
    ]);

    const suggestedValues = Array.from(
      valueDatalist!.querySelectorAll("option"),
    ).map((opt) => opt.getAttribute("value"));
    expect(suggestedValues).toEqual([
      "application/json",
      "application/x-www-form-urlencoded",
      "multipart/form-data",
      "text/plain",
      "application/xml",
      "*/*",
    ]);

    // Custom header name and value outside the suggestions work normally
    fireEvent.change(nameInput, { target: { value: "X-Custom-Header" } });
    fireEvent.change(valueInput, { target: { value: "custom-value-42" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(onBuildValidRequest).toHaveBeenCalledTimes(1);
    expect(onBuildValidRequest.mock.calls[0]?.[0]?.headers).toEqual({
      "x-custom-header": "custom-value-42",
    });
  });
});
