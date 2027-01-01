import { Paperclip } from "lucide-react";
import { useCallback } from "react";

import {
  PromptInputButton,
  usePromptInputAttachments,
} from "@/components/ai-elements/prompt-input";
import { useGlobalFilePicker } from "@/components/pi/GlobalFilePicker";

/** Everything the 📎 button accepts: photos, audio, video, PDFs, text, markdown, JSON and code files. */
export const CHAT_ATTACH_ACCEPT =
  "image/*,audio/*,video/*,.pdf,.txt,.md,.markdown,.json,.js,.jsx,.ts,.tsx,.mjs,.cjs,.py,.java,.kt,.swift,.c,.h,.cpp,.hpp,.cs,.go,.rs,.rb,.php,.sh,.bash,.sql,.css,.scss,.html,.htm,.xml,.vue,.svelte,.yaml,.yml,.toml,.csv,.gradle,.dart,.lua,.r,.pl,application/pdf,application/json,text/plain,text/markdown,text/csv,application/javascript,text/javascript,application/xml,text/html,text/css";

/**
 * One-tap attach button in the composer bar (📎): photos and files.
 * It opens the app-wide GlobalFilePicker, which clicks a mounted real file input
 * directly inside the tap gesture so the native Android APK picker opens.
 */
export function AttachButton() {
  const { files, add } = usePromptInputAttachments();
  const { pickFiles } = useGlobalFilePicker();

  const openPicker = useCallback(() => {
    void pickFiles({ accept: CHAT_ATTACH_ACCEPT, multiple: true }).then((picked) => {
      if (picked.length > 0) add(picked);
    });
  }, [add, pickFiles]);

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
    </span>
  );
}
