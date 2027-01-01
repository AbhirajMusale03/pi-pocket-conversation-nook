import { Paperclip } from "lucide-react";
import { useCallback, useRef, type ChangeEvent } from "react";

import {
  PromptInputButton,
  usePromptInputAttachments,
} from "@/components/ai-elements/prompt-input";

/** Everything the 📎 button accepts: photos, audio, video, PDFs, text, markdown, JSON and code files. */
export const CHAT_ATTACH_ACCEPT =
  "image/*,audio/*,video/*,.pdf,.txt,.md,.markdown,.json,.js,.jsx,.ts,.tsx,.mjs,.cjs,.py,.java,.kt,.swift,.c,.h,.cpp,.hpp,.cs,.go,.rs,.rb,.php,.sh,.bash,.sql,.css,.scss,.html,.htm,.xml,.vue,.svelte,.yaml,.yml,.toml,.csv,.gradle,.dart,.lua,.r,.pl,application/pdf,application/json,text/plain,text/markdown,text/csv,application/javascript,text/javascript,application/xml,text/html,text/css";

/**
 * One-tap attach button in the composer bar (📎): photos and files.
 * The real file input sits invisibly over the button with an explicit ref, so a
 * tap in an Android APK WebView reaches the input directly and opens the native
 * photos/documents picker. The button also calls `.click()` on the same ref.
 */
export function AttachButton() {
  const { files, add, openFileDialog, fileInputRef } = usePromptInputAttachments();
  const nativeInputRef = useRef<HTMLInputElement | null>(null);

  const openPicker = useCallback(() => {
    const input = nativeInputRef.current ?? fileInputRef.current;
    if (!input) {
      openFileDialog();
      return;
    }
    // Clear any previous pick so choosing the same file again still fires change.
    try {
      input.value = "";
    } catch {
      // Some WebViews lock the value setter; clicking still opens the picker.
    }
    input.click();
  }, [fileInputRef, openFileDialog]);

  const handlePicked = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const picked = event.currentTarget.files;
      if (picked && picked.length > 0) add(picked);
      event.currentTarget.value = "";
    },
    [add],
  );

  return (
    <span className="relative inline-flex shrink-0 items-center justify-center">
      <PromptInputButton
        type="button"
        aria-label="Attach photo or file"
        title="Attach photo, text, code or PDF file"
        onClick={(event) => {
          event.stopPropagation();
          openPicker();
        }}
        onPointerDown={(event) => event.stopPropagation()}
        onTouchStart={(event) => event.stopPropagation()}
        className="relative size-10 cursor-pointer touch-manipulation select-none rounded-full text-foreground/80 transition-transform duration-200 ease-out hover:text-foreground active:scale-90"
      >
        <Paperclip className="size-4" />
        {files.length > 0 && (
          <span className="pointer-events-none absolute -right-0.5 -top-0.5 grid size-3.5 place-items-center rounded-full bg-sanctuary-gold text-[0.55rem] font-bold text-[#1B1503]">
            {files.length}
          </span>
        )}
      </PromptInputButton>
      {/* Visually hidden but full-size, not display:none, so Android WebView opens the picker. */}
      <input
        ref={nativeInputRef}
        type="file"
        accept={CHAT_ATTACH_ACCEPT}
        multiple
        onChange={handlePicked}
        className="absolute inset-0 z-10 size-full cursor-pointer opacity-0"
        tabIndex={-1}
        aria-hidden="true"
        data-pi-native-file-input=""
      />
    </span>
  );
}
