// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { ApiError } from "../../../lib/api";
import { useProjectContext } from "../../shell/ProjectProvider";
import { CreateProjectDialog } from "../CreateProjectDialog";
import { DeleteProjectDialog } from "../DeleteProjectDialog";
import { EmptyProjectsState } from "../EmptyProjectsState";
import { RenameProjectDialog } from "../RenameProjectDialog";

vi.mock("../../shell/ProjectProvider", () => ({
  useProjectContext: vi.fn(),
}));

const PROJECT_ONE = {
  id: "proj-1",
  name: "Payments Sandbox",
  ownerId: "user-1",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

const PROJECT_TWO = {
  id: "proj-2",
  name: "Auth Gateway",
  ownerId: "user-1",
  createdAt: "2026-12-02T00:00:00.000Z",
  updatedAt: "2026-12-02T00:00:00.000Z",
};

describe("Project management dialogs & empty state", () => {
  const createProjectMock = vi.fn();
  const renameProjectMock = vi.fn();
  const deleteProjectMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useProjectContext).mockReturnValue({
      projects: [PROJECT_ONE, PROJECT_TWO],
      activeProject: PROJECT_ONE,
      activeProjectId: PROJECT_ONE.id,
      setActiveProjectId: vi.fn(),
      isLoading: false,
      error: null,
      refreshProjects: vi.fn(),
      createProject: createProjectMock,
      renameProject: renameProjectMock,
      deleteProject: deleteProjectMock,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  describe("CreateProjectDialog", () => {
    it("opens and renders accessible dialog, labelled input, and action buttons with initial input focus", () => {
      render(<CreateProjectDialog open={true} onOpenChange={vi.fn()} />);

      expect(screen.getByRole("dialog", { name: "Create Project" })).toBeDefined();
      const input = screen.getByLabelText(/Project Name/i);
      expect(input).toBeDefined();
      expect(document.activeElement).toBe(input);
      expect(screen.getByRole("button", { name: "Cancel" })).toBeDefined();
      expect(
        screen.getByRole("button", { name: "Create Project" }),
      ).toBeDefined();
    });

    it("submits CreateProjectDialog on Enter (form submit) and blocks Escape during submission", async () => {
      const onOpenChange = vi.fn();
      let resolveCreate!: (project: typeof PROJECT_ONE) => void;
      createProjectMock.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveCreate = resolve;
          }),
      );

      render(<CreateProjectDialog open={true} onOpenChange={onOpenChange} />);

      const input = screen.getByLabelText(/Project Name/i) as HTMLInputElement;
      const dialog = screen.getByRole("dialog") as HTMLDialogElement;

      fireEvent.change(input, { target: { value: "Keyboard Project" } });
      fireEvent.submit(input.form!);

      expect(createProjectMock).toHaveBeenCalledWith({
        name: "Keyboard Project",
      });

      // Escape while pending must not close
      fireEvent(dialog, new Event("cancel", { cancelable: true }));
      expect(onOpenChange).not.toHaveBeenCalledWith(false);

      resolveCreate(PROJECT_ONE);
      await waitFor(() => {
        expect(onOpenChange).toHaveBeenCalledWith(false);
      });
    });

    it("validates required, whitespace-only, and min/max trimmed lengths", async () => {
      render(<CreateProjectDialog open={true} onOpenChange={vi.fn()} />);

      const input = screen.getByLabelText(/Project Name/i) as HTMLInputElement;
      const submit = screen.getByRole("button", { name: "Create Project" });

      // Empty
      fireEvent.click(submit);
      expect(screen.getByRole("alert").textContent).toBe(
        "Project name is required",
      );
      expect(input.getAttribute("aria-invalid")).toBe("true");
      expect(createProjectMock).not.toHaveBeenCalled();

      // Whitespace only
      fireEvent.change(input, { target: { value: "    " } });
      fireEvent.click(submit);
      expect(screen.getByRole("alert").textContent).toBe(
        "Project name is required",
      );

      // Over 100 trimmed characters
      fireEvent.change(input, { target: { value: "a".repeat(101) } });
      fireEvent.click(submit);
      expect(screen.getByRole("alert").textContent).toBe(
        "Project name must be at most 100 characters",
      );
      expect(createProjectMock).not.toHaveBeenCalled();

      // Valid 1-character and 100-character trimmed names
      createProjectMock.mockResolvedValue(PROJECT_ONE);
      fireEvent.change(input, { target: { value: `  ${"a".repeat(100)}  ` } });
      fireEvent.click(submit);
      await waitFor(() => {
        expect(createProjectMock).toHaveBeenCalledTimes(1);
      });
    });

    it("creates a project, closes the dialog, and clears input on reopen", async () => {
      const onOpenChange = vi.fn();
      const onCreated = vi.fn();
      createProjectMock.mockResolvedValueOnce(PROJECT_TWO);

      const { rerender } = render(
        <CreateProjectDialog
          open={true}
          onOpenChange={onOpenChange}
          onCreated={onCreated}
        />,
      );

      const input = screen.getByLabelText(/Project Name/i) as HTMLInputElement;
      fireEvent.change(input, { target: { value: "Auth Gateway" } });
      fireEvent.click(screen.getByRole("button", { name: "Create Project" }));

      await waitFor(() => {
        expect(createProjectMock).toHaveBeenCalledWith({
          name: "Auth Gateway",
        });
      });
      expect(onOpenChange).toHaveBeenCalledWith(false);
      expect(onCreated).toHaveBeenCalledWith(PROJECT_TWO);

      rerender(
        <CreateProjectDialog open={false} onOpenChange={onOpenChange} />,
      );
      rerender(<CreateProjectDialog open={true} onOpenChange={onOpenChange} />);
      expect((screen.getByLabelText(/Project Name/i) as HTMLInputElement).value).toBe(
        "",
      );
    });

    it("shows API error accessibly and keeps dialog open on failure", async () => {
      const onOpenChange = vi.fn();
      createProjectMock.mockRejectedValueOnce(
        new ApiError({
          status: 500,
          message: "Database unavailable",
          isNetworkError: false,
        }),
      );

      render(<CreateProjectDialog open={true} onOpenChange={onOpenChange} />);

      fireEvent.change(screen.getByLabelText(/Project Name/i), {
        target: { value: "Billing" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Create Project" }));

      await waitFor(() => {
        expect(screen.getByRole("alert").textContent).toBe(
          "Database unavailable",
        );
      });
      expect(onOpenChange).not.toHaveBeenCalledWith(false);
    });

    it("cancels without creating and prevents duplicate submissions while pending", async () => {
      const onOpenChange = vi.fn();
      let resolveCreate!: (project: typeof PROJECT_ONE) => void;
      createProjectMock.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveCreate = resolve;
          }),
      );

      render(<CreateProjectDialog open={true} onOpenChange={onOpenChange} />);

      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(onOpenChange).toHaveBeenCalledWith(false);
      expect(createProjectMock).not.toHaveBeenCalled();

      const input = screen.getByLabelText(/Project Name/i) as HTMLInputElement;
      fireEvent.change(input, { target: { value: "New Proj" } });
      const submit = screen.getByRole("button", { name: "Create Project" });
      fireEvent.click(submit);
      fireEvent.click(submit);

      expect(createProjectMock).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("status").textContent).toBe("Creating...");
      expect(input.disabled).toBe(true);

      resolveCreate(PROJECT_ONE);
      await waitFor(() => {
        expect(onOpenChange).toHaveBeenCalledWith(false);
      });
    });
  });

  describe("RenameProjectDialog", () => {
    it("prefills current project name, focuses input, validates min/max length, and updates when target project changes", async () => {
      const onOpenChange = vi.fn();
      const { rerender } = render(
        <RenameProjectDialog
          project={PROJECT_ONE}
          open={true}
          onOpenChange={onOpenChange}
        />,
      );

      const input = screen.getByLabelText(/Project Name/i) as HTMLInputElement;
      expect(input.value).toBe(PROJECT_ONE.name);
      expect(document.activeElement).toBe(input);

      fireEvent.change(input, { target: { value: "   " } });
      fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
      expect(screen.getByRole("alert").textContent).toBe(
        "Project name is required",
      );

      fireEvent.change(input, { target: { value: "b".repeat(101) } });
      fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
      expect(screen.getByRole("alert").textContent).toBe(
        "Project name must be at most 100 characters",
      );
      expect(renameProjectMock).not.toHaveBeenCalled();

      // Switch target project while dialog remains mounted
      rerender(
        <RenameProjectDialog
          project={PROJECT_TWO}
          open={true}
          onOpenChange={onOpenChange}
        />,
      );

      expect(input.value).toBe(PROJECT_TWO.name);
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("submits RenameProjectDialog on Enter, blocks Escape while pending, and ignores stale-target errors", async () => {
      const onOpenChange = vi.fn();
      let rejectRename!: (error: Error) => void;
      renameProjectMock
        .mockResolvedValueOnce({ ...PROJECT_ONE, name: "Renamed Via Enter" })
        .mockImplementationOnce(
          () =>
            new Promise((_, reject) => {
              rejectRename = reject;
            }),
        );

      const { rerender } = render(
        <RenameProjectDialog
          project={PROJECT_ONE}
          open={true}
          onOpenChange={onOpenChange}
        />,
      );

      const input = screen.getByLabelText(/Project Name/i) as HTMLInputElement;
      fireEvent.change(input, { target: { value: "Renamed Via Enter" } });
      fireEvent.submit(input.form!);

      await waitFor(() => {
        expect(renameProjectMock).toHaveBeenCalledWith(PROJECT_ONE.id, {
          name: "Renamed Via Enter",
        });
      });
      expect(onOpenChange).toHaveBeenCalledWith(false);

      // Re-open, submit, verify Escape blocked while pending, and switch target before failure
      onOpenChange.mockClear();
      rerender(
        <RenameProjectDialog
          project={PROJECT_ONE}
          open={true}
          onOpenChange={onOpenChange}
        />,
      );
      fireEvent.change(input, { target: { value: "Stale Rename" } });
      fireEvent.submit(input.form!);

      const dialog = screen.getByRole("dialog") as HTMLDialogElement;
      fireEvent(dialog, new Event("cancel", { cancelable: true }));
      expect(onOpenChange).not.toHaveBeenCalledWith(false);

      rerender(
        <RenameProjectDialog
          project={PROJECT_TWO}
          open={true}
          onOpenChange={onOpenChange}
        />,
      );
      rejectRename(
        new ApiError({
          status: 500,
          message: "Old project error",
          isNetworkError: false,
        }),
      );

      await waitFor(() => {
        expect(screen.queryByRole("alert")).toBeNull();
      });
    });

    it("renames successfully, handles API error, cancel, and duplicate submissions", async () => {
      const onOpenChange = vi.fn();
      let resolveRename!: (project: typeof PROJECT_ONE) => void;
      renameProjectMock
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
              resolveRename = resolve;
            }),
        );

      render(
        <RenameProjectDialog
          project={PROJECT_ONE}
          open={true}
          onOpenChange={onOpenChange}
        />,
      );

      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(onOpenChange).toHaveBeenCalledWith(false);

      const input = screen.getByLabelText(/Project Name/i);
      fireEvent.change(input, { target: { value: "Payments Prod" } });
      const saveBtn = screen.getByRole("button", { name: "Save Changes" });

      // API failure keeps dialog open
      fireEvent.click(saveBtn);
      await waitFor(() => {
        expect(screen.getByRole("alert").textContent).toBe("Project not found");
      });

      // Duplicate submission lock while pending
      fireEvent.click(saveBtn);
      fireEvent.click(saveBtn);
      expect(renameProjectMock).toHaveBeenCalledTimes(2);
      expect(screen.getByRole("status").textContent).toBe("Saving...");

      resolveRename({ ...PROJECT_ONE, name: "Payments Prod" });
      await waitFor(() => {
        expect(onOpenChange).toHaveBeenCalledWith(false);
      });
    });
  });

  describe("DeleteProjectDialog", () => {
    it("shows permanent-deletion warning and requires exact case-sensitive match without trimming", async () => {
      const onOpenChange = vi.fn();
      render(
        <DeleteProjectDialog
          project={PROJECT_ONE}
          open={true}
          onOpenChange={onOpenChange}
        />,
      );

      expect(screen.getByText(/permanently delete all associated endpoints/i)).toBeDefined();

      const confirmInput = screen.getByLabelText(
        new RegExp(`Type ${PROJECT_ONE.name} to confirm deletion`),
      ) as HTMLInputElement;
      const deleteBtn = screen.getByRole("button", {
        name: "Delete Project",
      }) as HTMLButtonElement;

      expect(document.activeElement).toBe(confirmInput);
      expect(deleteBtn.disabled).toBe(true);

      // Incorrect casing rejected (including Enter submit)
      fireEvent.change(confirmInput, { target: { value: "payments sandbox" } });
      expect(deleteBtn.disabled).toBe(true);
      fireEvent.submit(confirmInput.form!);
      expect(deleteProjectMock).not.toHaveBeenCalled();

      // Leading/trailing whitespace rejected
      fireEvent.change(confirmInput, {
        target: { value: ` ${PROJECT_ONE.name} ` },
      });
      expect(deleteBtn.disabled).toBe(true);

      // Exact match enables button
      fireEvent.change(confirmInput, { target: { value: PROJECT_ONE.name } });
      expect(deleteBtn.disabled).toBe(false);
    });

    it("deletes project, handles API failure, cancel, pending state, and duplicate submissions", async () => {
      const onOpenChange = vi.fn();
      let resolveDelete!: () => void;
      deleteProjectMock
        .mockRejectedValueOnce(
          new ApiError({
            status: 500,
            message: "Failed to delete project",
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
        <DeleteProjectDialog
          project={PROJECT_ONE}
          open={true}
          onOpenChange={onOpenChange}
        />,
      );

      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(onOpenChange).toHaveBeenCalledWith(false);
      expect(deleteProjectMock).not.toHaveBeenCalled();

      const confirmInput = screen.getByLabelText(
        new RegExp(`Type ${PROJECT_ONE.name} to confirm deletion`),
      ) as HTMLInputElement;
      fireEvent.change(confirmInput, { target: { value: PROJECT_ONE.name } });

      const deleteBtn = screen.getByRole("button", { name: "Delete Project" });
      fireEvent.click(deleteBtn);

      await waitFor(() => {
        expect(screen.getByRole("alert").textContent).toBe(
          "Failed to delete project",
        );
      });

      // Retry -> pending & duplicate click lock
      fireEvent.click(deleteBtn);
      fireEvent.click(deleteBtn);
      expect(deleteProjectMock).toHaveBeenCalledTimes(2);
      expect(screen.getByRole("status").textContent).toBe("Deleting...");
      expect(confirmInput.disabled).toBe(true);

      resolveDelete();
      await waitFor(() => {
        expect(onOpenChange).toHaveBeenCalledWith(false);
      });
    });

    it("resets confirmation and errors on reopen/target change, blocks Escape during delete, and ignores stale-target errors", async () => {
      const onOpenChange = vi.fn();
      let rejectDelete!: (error: Error) => void;
      deleteProjectMock
        .mockRejectedValueOnce(
          new ApiError({
            status: 500,
            message: "Delete error",
            isNetworkError: false,
          }),
        )
        .mockImplementationOnce(
          () =>
            new Promise((_, reject) => {
              rejectDelete = reject;
            }),
        );

      const { rerender } = render(
        <DeleteProjectDialog
          project={PROJECT_ONE}
          open={true}
          onOpenChange={onOpenChange}
        />,
      );

      const confirmInput = screen.getByLabelText(
        new RegExp(`Type ${PROJECT_ONE.name} to confirm deletion`),
      ) as HTMLInputElement;
      fireEvent.change(confirmInput, { target: { value: PROJECT_ONE.name } });
      fireEvent.submit(confirmInput.form!);

      await waitFor(() => {
        expect(screen.getByRole("alert").textContent).toBe("Delete error");
      });

      // Close & reopen resets confirmation and error
      rerender(
        <DeleteProjectDialog
          project={PROJECT_ONE}
          open={false}
          onOpenChange={onOpenChange}
        />,
      );
      rerender(
        <DeleteProjectDialog
          project={PROJECT_ONE}
          open={true}
          onOpenChange={onOpenChange}
        />,
      );
      expect(
        (
          screen.getByLabelText(
            new RegExp(`Type ${PROJECT_ONE.name} to confirm deletion`),
          ) as HTMLInputElement
        ).value,
      ).toBe("");
      expect(screen.queryByRole("alert")).toBeNull();

      // Pending delete blocks Escape, and switching target resets confirmation & ignores stale error
      const freshInput = screen.getByLabelText(
        new RegExp(`Type ${PROJECT_ONE.name} to confirm deletion`),
      ) as HTMLInputElement;
      fireEvent.change(freshInput, { target: { value: PROJECT_ONE.name } });
      fireEvent.submit(freshInput.form!);

      const dialog = screen.getByRole("dialog") as HTMLDialogElement;
      fireEvent(dialog, new Event("cancel", { cancelable: true }));
      expect(onOpenChange).not.toHaveBeenCalledWith(false);

      rerender(
        <DeleteProjectDialog
          project={PROJECT_TWO}
          open={true}
          onOpenChange={onOpenChange}
        />,
      );
      expect(
        (
          screen.getByLabelText(
            new RegExp(`Type ${PROJECT_TWO.name} to confirm deletion`),
          ) as HTMLInputElement
        ).value,
      ).toBe("");

      rejectDelete(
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

    it("wraps long unbroken project names in the warning banner and confirmation label while preserving exact-match deletion", async () => {
      const longName = "p".repeat(100);
      const longProject = { ...PROJECT_ONE, name: longName };
      deleteProjectMock.mockResolvedValueOnce(undefined);

      render(
        <DeleteProjectDialog
          project={longProject}
          open={true}
          onOpenChange={vi.fn()}
        />,
      );

      const warningName = screen.getByText(longName);
      expect(warningName.className).toContain("break-all");
      expect(warningName.parentElement?.className).toContain(
        "[overflow-wrap:anywhere]",
      );

      const labelText = `Type ${longName} to confirm deletion`;
      const labelEl = screen.getByText(labelText);
      expect(labelEl.className).toContain("break-words");
      expect(labelEl.className).toContain("[overflow-wrap:anywhere]");

      const input = screen.getByLabelText(
        new RegExp(labelText),
      ) as HTMLInputElement;
      const deleteBtn = screen.getByRole("button", {
        name: "Delete Project",
      }) as HTMLButtonElement;
      expect(deleteBtn.disabled).toBe(true);

      fireEvent.change(input, { target: { value: longName.slice(0, 99) } });
      expect(deleteBtn.disabled).toBe(true);

      fireEvent.change(input, { target: { value: longName } });
      expect(deleteBtn.disabled).toBe(false);

      fireEvent.click(deleteBtn);
      await waitFor(() => {
        expect(deleteProjectMock).toHaveBeenCalledWith(longProject.id);
      });
    });
  });

  describe("EmptyProjectsState", () => {
    it("renders empty-state copy and invokes onCreateProject when clicked", () => {
      const onCreateProject = vi.fn();
      render(<EmptyProjectsState onCreateProject={onCreateProject} />);

      expect(
        screen.getByRole("heading", { name: "Create your first project" }),
      ).toBeDefined();
      expect(screen.getByText(/You do not have any projects yet/i)).toBeDefined();

      fireEvent.click(screen.getByRole("button", { name: "Create Project" }));
      expect(onCreateProject).toHaveBeenCalledTimes(1);
    });
  });
});
