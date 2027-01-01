import { Paperclip } from "lucide-react";
import { useCallback, useRef } from "react";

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
 * It opens the app-wide GlobalFilePicker through an explicit touch-to-DOM bridge:
 * on touch, the mounted real file input is moved under the finger and opened inside the
 * touch gesture, so the Android WebView native picker opens without swallowed events.
 */
export function AttachButton() {
  const { files, add } = usePromptInputAttachments();
  const { pickFiles, pickFilesFromTouch } = useGlobalFilePicker();
  const touchOpenRef = useRef(false);

  const addPicked = useCallback(
    (picked: File[]) => {
      if (picked.length > 0) add(picked);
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
          // A browser click right after our touchend bridge is the same gesture.
          if (touchOpenRef.current) return;
          void pickFiles({ accept: CHAT_ATTACH_ACCEPT, multiple: true, trigger: event.currentTarget }).then(addPicked);
        }}
        onPointerDown={(event) => event.stopPropagation()}
        onTouchStart={(event) => event.stopPropagation()}
        onTouchEnd={(event) => {
          event.stopPropagation();
          touchOpenRef.current = true;
          window.setTimeout(() => {
            touchOpenRef.current = false;
          }, 600);
          // Touch bridge: open the real mounted file input right inside the touch gesture.
          const trigger = event.currentTarget as HTMLElement;
          void pickFilesFromTouch(trigger, { accept: CHAT_ATTACH_ACCEPT, multiple: true }).then(addPicked);
        }}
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
