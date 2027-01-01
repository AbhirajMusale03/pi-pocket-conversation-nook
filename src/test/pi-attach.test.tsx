import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PromptInput } from "@/components/ai-elements/prompt-input";
import { AttachButton, CHAT_ATTACH_ACCEPT } from "@/components/pi/AttachButton";

afterEach(cleanup);

function renderAttach() {
  render(
    <PromptInput onSubmit={() => {}} accept={CHAT_ATTACH_ACCEPT} multiple>
      <AttachButton />
    </PromptInput>,
  );
  const button = screen.getByRole("button", { name: "Attach photo or file" });
  const input = document.querySelector<HTMLInputElement>("[data-pi-native-file-input]");
  if (!input) throw new Error("native file input is not mounted");
  return { button, input };
}

describe("Native Android file attach button", () => {
  it("keeps a real, non display-none file input with image and PDF accept types", () => {
    const { input } = renderAttach();
    expect(input.type).toBe("file");
    expect(input.accept).toContain("image/*");
    expect(input.accept).toContain("application/pdf");
    expect(input.multiple).toBe(true);
    expect(input.getAttribute("aria-hidden")).toBe("true");
    expect(input.tabIndex).toBe(-1);
    expect(input.className).not.toContain("hidden");
    expect(input.className).not.toContain("sr-only");
    expect(input.className).toContain("opacity-0");
  });

  it("opens the picker by calling click() on the ref'd input from the button tap", () => {
    const { button, input } = renderAttach();
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    const notPrevented = fireEvent.click(button);
    expect(notPrevented).toBe(true);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy.mock.instances[0]).toBe(input);
    clickSpy.mockRestore();
  });

  it("adds picked files and clears the input value so the same file can be picked again", () => {
    const { input } = renderAttach();
    const file = new File(["hello"], "note.txt", { type: "text/plain" });
    fireEvent.change(input, { target: { files: [file] } });
    expect(screen.getByText("1")).toBeInTheDocument();
    expect(input.value).toBe("");
  });
});
