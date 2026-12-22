// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import { ApiError, api } from "../../../lib/api";
import { DeleteAccountDialog } from "../DeleteAccountDialog";

vi.mock("../../../lib/api", async () => {
  const actual = await vi.importActual<typeof import("../../../lib/api")>(
    "../../../lib/api",
  );
  return {
    ...actual,
    api: {
      ...actual.api,
      account: {
        delete: vi.fn(),
      },
    },
  };
});

const EMAIL = "jane@example.com";

describe("DeleteAccountDialog", () => {
  beforeEach(() => {
    vi.mocked(api.account.delete).mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("opens with warning and focus, and requires the exact email", async () => {
    const onAccountDeleted = vi.fn();
    render(
      <DeleteAccountDialog
        email={EMAIL}
        open={true}
        onOpenChange={vi.fn()}
        onAccountDeleted={onAccountDeleted}
      />,
    );

    expect(
      screen.getByRole("dialog", { name: "Delete Account?" }),
    ).toBeDefined();
    expect(screen.getByText(/will permanently delete this account/i)).toBeDefined();
    expect(screen.getAllByText(/cannot be undone/i).length).toBeGreaterThan(0);

    const input = screen.getByLabelText(
      new RegExp(`Type ${EMAIL} to confirm deletion`),
    ) as HTMLInputElement;
    expect(document.activeElement).toBe(input);

    const deleteButton = screen.getByRole("button", {
      name: "Delete Account",
    }) as HTMLButtonElement;
    expect(deleteButton.disabled).toBe(true);

    fireEvent.change(input, { target: { value: "JANE@example.com" } });
    expect(deleteButton.disabled).toBe(true);
    fireEvent.submit(input.form!);
    expect(api.account.delete).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: ` ${EMAIL} ` } });
    expect(deleteButton.disabled).toBe(true);

    fireEvent.change(input, { target: { value: EMAIL } });
    expect(deleteButton.disabled).toBe(false);
  });

  it("cancels without calling the API", async () => {
    const onOpenChange = vi.fn();
    render(
      <DeleteAccountDialog
        email={EMAIL}
        open={true}
        onOpenChange={onOpenChange}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(api.account.delete).not.toHaveBeenCalled();
  });

  it("deletes once on success, shows loading, blocks duplicates and Escape, and notifies", async () => {
    const onOpenChange = vi.fn();
    const onAccountDeleted = vi.fn();
    let resolveDelete!: () => void;
    vi.mocked(api.account.delete).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveDelete = resolve;
        }),
    );

    render(
      <DeleteAccountDialog
        email={EMAIL}
        open={true}
        onOpenChange={onOpenChange}
        onAccountDeleted={onAccountDeleted}
      />,
    );

    const input = screen.getByLabelText(
      new RegExp(`Type ${EMAIL} to confirm deletion`),
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { value: EMAIL } });

    const deleteButton = screen.getByRole("button", {
      name: "Delete Account",
    });
    fireEvent.click(deleteButton);
    fireEvent.click(deleteButton);
    fireEvent.submit(input.form!);

    expect(api.account.delete).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toBe("Deleting...");
    expect(input.disabled).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    const dialog = screen.getByRole("dialog") as HTMLDialogElement;
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(onOpenChange).not.toHaveBeenCalledWith(false);

    resolveDelete();
    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
    expect(onAccountDeleted).toHaveBeenCalledTimes(1);
    expect(api.account.delete).toHaveBeenCalledTimes(1);
  });

  it("shows API errors, keeps the dialog open, and allows retry", async () => {
    const onOpenChange = vi.fn();
    const onAccountDeleted = vi.fn();
    vi.mocked(api.account.delete)
      .mockRejectedValueOnce(
        new ApiError({
          status: 500,
          message: "Deletion failed",
          isNetworkError: false,
        }),
      )
      .mockResolvedValueOnce(undefined);

    render(
      <DeleteAccountDialog
        email={EMAIL}
        open={true}
        onOpenChange={onOpenChange}
        onAccountDeleted={onAccountDeleted}
      />,
    );

    const input = screen.getByLabelText(
      new RegExp(`Type ${EMAIL} to confirm deletion`),
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { value: EMAIL } });
    fireEvent.click(screen.getByRole("button", { name: "Delete Account" }));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe("Deletion failed");
    });
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(onAccountDeleted).not.toHaveBeenCalled();
    expect(input.value).toBe(EMAIL);

    fireEvent.click(screen.getByRole("button", { name: "Delete Account" }));
    await waitFor(() => {
      expect(onAccountDeleted).toHaveBeenCalledTimes(1);
    });
    expect(api.account.delete).toHaveBeenCalledTimes(2);
  });

  it("treats 401 as stale session without claiming deletion", async () => {
    const onOpenChange = vi.fn();
    const onAccountDeleted = vi.fn();
    const onSessionStale = vi.fn();
    vi.mocked(api.account.delete).mockRejectedValueOnce(
      new ApiError({
        status: 401,
        message: "Authentication required",
        isNetworkError: false,
      }),
    );

    render(
      <DeleteAccountDialog
        email={EMAIL}
        open={true}
        onOpenChange={onOpenChange}
        onAccountDeleted={onAccountDeleted}
        onSessionStale={onSessionStale}
      />,
    );

    const input = screen.getByLabelText(
      new RegExp(`Type ${EMAIL} to confirm deletion`),
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { value: EMAIL } });
    fireEvent.click(screen.getByRole("button", { name: "Delete Account" }));

    await waitFor(() => {
      expect(onSessionStale).toHaveBeenCalledTimes(1);
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onAccountDeleted).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("treats 404 as stale session without claiming deletion", async () => {
    const onAccountDeleted = vi.fn();
    const onSessionStale = vi.fn();
    vi.mocked(api.account.delete).mockRejectedValueOnce(
      new ApiError({
        status: 404,
        message: "Account not found",
        isNetworkError: false,
      }),
    );

    render(
      <DeleteAccountDialog
        email={EMAIL}
        open={true}
        onOpenChange={vi.fn()}
        onAccountDeleted={onAccountDeleted}
        onSessionStale={onSessionStale}
      />,
    );

    const input = screen.getByLabelText(
      new RegExp(`Type ${EMAIL} to confirm deletion`),
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { value: EMAIL } });
    fireEvent.click(screen.getByRole("button", { name: "Delete Account" }));

    await waitFor(() => {
      expect(onSessionStale).toHaveBeenCalledTimes(1);
    });
    expect(onAccountDeleted).not.toHaveBeenCalled();
  });

  it("clears confirmation text and errors on reopen", async () => {
    vi.mocked(api.account.delete).mockRejectedValueOnce(
      new ApiError({
        status: 500,
        message: "Deletion failed",
        isNetworkError: false,
      }),
    );

    const { rerender } = render(
      <DeleteAccountDialog email={EMAIL} open={true} onOpenChange={vi.fn()} />,
    );

    const input = screen.getByLabelText(
      new RegExp(`Type ${EMAIL} to confirm deletion`),
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { value: EMAIL } });
    fireEvent.click(screen.getByRole("button", { name: "Delete Account" }));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe("Deletion failed");
    });

    rerender(
      <DeleteAccountDialog email={EMAIL} open={false} onOpenChange={vi.fn()} />,
    );
    rerender(
      <DeleteAccountDialog email={EMAIL} open={true} onOpenChange={vi.fn()} />,
    );

    expect(
      (
        screen.getByLabelText(
          new RegExp(`Type ${EMAIL} to confirm deletion`),
        ) as HTMLInputElement
      ).value,
    ).toBe("");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("uses semantic error tokens for the warning summary and Alert for API errors", async () => {
    vi.mocked(api.account.delete).mockRejectedValueOnce(
      new ApiError({
        status: 500,
        message: "Server error",
        isNetworkError: false,
      }),
    );

    render(
      <DeleteAccountDialog email={EMAIL} open={true} onOpenChange={vi.fn()} />,
    );

    const warningCopy = screen.getByText("This action cannot be undone.");
    const warningBox = warningCopy.closest("div") as HTMLElement;
    expect(warningBox.className).toContain("border-error-border");
    expect(warningBox.className).toContain("bg-error-bg");
    expect(warningBox.className).not.toContain("bg-error/10");

    const input = screen.getByLabelText(
      new RegExp(`Type ${EMAIL} to confirm deletion`),
    );
    fireEvent.change(input, { target: { value: EMAIL } });
    fireEvent.click(screen.getByRole("button", { name: "Delete Account" }));

    const alert = await screen.findByRole("alert");
    expect(alert.className).toContain("border-error-border");
    expect(alert.className).toContain("bg-error-bg");
    expect(alert.className).not.toContain("bg-error/10");
  });
});
