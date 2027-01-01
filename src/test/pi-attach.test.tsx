import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PromptInput } from "@/components/ai-elements/prompt-input";
import { AttachButton, CHAT_ATTACH_ACCEPT } from "@/components/pi/AttachButton";
import { GlobalFilePickerProvider } from "@/components/pi/GlobalFilePicker";

afterEach(cleanup);

function renderAttach() {
  render(
    <GlobalFilePickerProvider>
      <PromptInput onSubmit={() => {}} accept={CHAT_ATTACH_ACCEPT} multiple>
        <AttachButton />
      </PromptInput>
    </GlobalFilePickerProvider>,
  );
  const button = screen.getByRole("button", { name: "Attach photo or file" });
  const input = document.querySelector<HTMLInputElement>("[data-pi-global-file-input]");
  if (!input) throw new Error("global file input is not mounted");
  return { button, input };
}

describe("Native Android file attach button", () => {
  it("uses a mounted, non display-none global file input", () => {
    const { input } = renderAttach();
    expect(input.type).toBe("file");
    expect(input.getAttribute("aria-hidden")).toBe("true");
    expect(input.tabIndex).toBe(-1);
    expect(input.className).not.toContain("hidden");
    expect(input.className).not.toContain("sr-only");
    expect(input.className).toContain("opacity-0");
  });

  it("opens the picker by calling click() on the global input from the button tap", () => {
    const { button, input } = renderAttach();
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    const notPrevented = fireEvent.click(button);
    expect(notPrevented).toBe(true);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy.mock.instances[0]).toBe(input);
    expect(input.accept).toBe(CHAT_ATTACH_ACCEPT);
    expect(input.accept).toContain("image/*");
    expect(input.accept).toContain("application/pdf");
    expect(input.accept).toContain("video/*");
    expect(input.multiple).toBe(true);
    clickSpy.mockRestore();
  });

  it("opens the picker from the touch-to-DOM bridge on touchend", () => {
    const { button, input } = renderAttach();
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    fireEvent.touchEnd(button);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy.mock.instances[0]).toBe(input);
    expect(input.accept).toBe(CHAT_ATTACH_ACCEPT);
    clickSpy.mockRestore();
  });

  it("does not open twice when a synthetic click follows the touch bridge", async () => {
    const { button, input } = renderAttach();
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    fireEvent.touchEnd(button);
    fireEvent.click(button);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    clickSpy.mockRestore();
    const file = new File(["hello"], "note.txt", { type: "text/plain" });
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText("1")).toBeInTheDocument();
  });

  it("adds picked files and clears the input value so the same file can be picked again", async () => {
    const { button, input } = renderAttach();
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    fireEvent.click(button);
    clickSpy.mockRestore();
    const file = new File(["hello"], "note.txt", { type: "text/plain" });
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText("1")).toBeInTheDocument();
    expect(input.value).toBe("");
  });

  it("resolves a cancelled picker cleanly so the next pick still works", () => {
    const { button, input } = renderAttach();
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    fireEvent.click(button);
    input.dispatchEvent(new Event("cancel"));
    clickSpy.mockClear();
    fireEvent.click(button);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    clickSpy.mockRestore();
  });
});
