import { FileCode2, FileJson, FileText, Film, Music, X } from "lucide-react";

import { PromptInputHeader, usePromptInputAttachments } from "@/components/ai-elements/prompt-input";
import { fileBadge } from "@/lib/pi/attachments";

/** Clean preview bar of picked files, shown above the message box before sending. */
export function AttachmentsPreview() {
  const { files, remove } = usePromptInputAttachments();
  if (files.length === 0) return null;

  return (
    <PromptInputHeader className="order-first w-full gap-2 px-3 pb-2 pt-1">
      {files.map((file) => {
        const name = file.filename ?? "file";
        const mediaType = file.mediaType ?? "";
        const badge = fileBadge(name, mediaType);
        const isImage = mediaType.startsWith("image/");
        const isAudio = mediaType.startsWith("audio/");
        const isVideo = mediaType.startsWith("video/");
        const isJson = badge === "JSON";
        const isCode = badge === "Code";
        return (
          <div
            key={file.id}
            className="relative flex max-w-[12rem] items-center gap-2 rounded-xl border border-sanctuary-gold/20 bg-surface py-1.5 pl-1.5 pr-7 shadow-sm transition-transform duration-200 ease-out animate-rise"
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
                ) : isCode ? (
                  <FileCode2 className="size-4" />
                ) : (
                  <FileText className="size-4" />
                )}
              </span>
            )}
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-xs text-foreground">{name}</span>
              <span className="text-[0.6rem] uppercase tracking-[0.12em] text-muted-foreground">{badge}</span>
            </span>
            <button
              type="button"
              onClick={() => remove(file.id)}
              aria-label={`Remove ${name}`}
              className="absolute right-1 top-1 rounded-full p-1 text-muted-foreground transition-colors hover:bg-surface-deep hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          </div>
        );
      })}
    </PromptInputHeader>
  );
}
