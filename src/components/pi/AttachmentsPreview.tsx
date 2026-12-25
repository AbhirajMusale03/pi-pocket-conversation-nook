import { FileJson, FileText, Film, Music, X } from "lucide-react";

import { PromptInputHeader, usePromptInputAttachments } from "@/components/ai-elements/prompt-input";

/** Clean preview bar of picked files, shown above the message box before sending. */
export function AttachmentsPreview() {
  const { files, remove } = usePromptInputAttachments();
  if (files.length === 0) return null;

  return (
    <PromptInputHeader className="order-first w-full gap-2 px-3 pb-2 pt-1">
      {files.map((file) => {
        const isImage = file.mediaType?.startsWith("image/");
        const isJson = file.filename?.toLowerCase().endsWith(".json");
        const isAudio = file.mediaType?.startsWith("audio/");
        const isVideo = file.mediaType?.startsWith("video/");
        return (
          <div
            key={file.id}
            className="relative flex max-w-[11rem] items-center gap-2 rounded-xl border border-border bg-surface py-1.5 pl-1.5 pr-7 animate-rise"
          >
            {isImage ? (
              <img src={file.url} alt="" loading="lazy" decoding="async" draggable={false} className="size-9 rounded-lg object-cover" />
            ) : (
              <span className="flex size-9 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                {isAudio ? (
                  <Music className="size-4" />
                ) : isVideo ? (
                  <Film className="size-4" />
                ) : isJson ? (
                  <FileJson className="size-4" />
                ) : (
                  <FileText className="size-4" />
                )}
              </span>
            )}
            <span className="truncate text-xs text-foreground">{file.filename ?? "file"}</span>
            <button
              type="button"
              onClick={() => remove(file.id)}
              aria-label={`Remove ${file.filename ?? "file"}`}
              className="absolute right-1 top-1 rounded-full p-1 text-muted-foreground hover:bg-surface-deep hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          </div>
        );
      })}
    </PromptInputHeader>
  );
}
