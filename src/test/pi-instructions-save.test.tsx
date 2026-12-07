import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const save = vi.hoisted(() => vi.fn());
vi.mock("@/lib/pi/cloud-sync", () => ({ saveCustomInstructions: save }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
import { CustomInstructionsEditor } from "@/components/pi/CustomInstructionsEditor";

describe("Explicit instruction save", () => {
  beforeEach(() => save.mockReset());

  it("keeps edits unsaved until Save is tapped, then saves the exact edited text", async () => {
    save.mockResolvedValue("local");
    render(
      <CustomInstructionsEditor instructions="Original text" defaultInstructions="Default text" />,
    );
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "My updated instructions\nKeep every word." },
    });
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "💾 Save Custom Instructions" }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith("My updated instructions\nKeep every word."),
    );
  });

  it("retains the draft when cloud saving fails so the same instructions can be retried", async () => {
    save.mockRejectedValueOnce(new Error("Cloud save failed")).mockResolvedValueOnce("cloud");
    render(
      <CustomInstructionsEditor instructions="Original text" defaultInstructions="Default text" />,
    );
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Do not lose this edit" } });
    fireEvent.click(screen.getByRole("button", { name: "💾 Save Custom Instructions" }));
    await waitFor(() => expect(screen.getByRole("textbox")).not.toBeDisabled());
    expect(screen.getByRole("textbox")).toHaveValue("Do not lose this edit");
    fireEvent.click(screen.getByRole("button", { name: "💾 Save Custom Instructions" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save).toHaveBeenLastCalledWith("Do not lose this edit");
  });
});
