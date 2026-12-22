import {
  Check,
  Bookmark,
  ChevronDown,
  Pencil,
  Copy,
  FileJson,
  FileText,
  Film,
  Globe,
  Music,
  RotateCcw,
  Square,
  Volume2,
} from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";

import {
  Message,
  MessageAction,
  MessageActions,
  MessageContent,
  MessageResponse,
} from "@/components/ai-elements/message";
import { canSpeak, speak } from "@/lib/pi/speech";
import { googleSearchUrl, stripRawHtml } from "@/lib/pi/search";
import type { PiUIMessage } from "@/lib/pi/types";

function textOf(message: PiUIMessage) {
  return message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
}

export const MessageView = memo(function MessageView({
  message,
  streaming,
  canRegenerate,
  onRegenerate,
  onEdit,
  onBookmark,
  onEnableSearch,
  searchOn,
  busy,
}: {
  message: PiUIMessage;
  streaming: boolean;
  canRegenerate: boolean;
  onRegenerate: () => void;
  onEdit: (message: PiUIMessage) => void;
  onBookmark: (message: PiUIMessage) => void;
  onEnableSearch: (messageId: string) => void;
  searchOn: boolean;
  busy: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const stopRef = useRef<(() => void) | null>(null);

  // Stop reading aloud if this reply leaves the screen.
  useEffect(() => () => stopRef.current?.(), []);

  if (message.role === "user") {
    const images = message.parts.filter(
      (p) => p.type === "file" && p.mediaType.startsWith("image/"),
    );
    const docs = message.parts.filter((p) => p.type === "data-attachment");
    const media = message.parts.filter(
      (p) =>
        p.type === "file" && (p.mediaType.startsWith("audio/") || p.mediaType.startsWith("video/")),
    );
    const text = textOf(message);
    return (
      <Message from="user" className="pi-message ml-auto max-w-[78%]">
        <MessageContent className="gap-2 font-serif text-[0.95rem] leading-[1.75] group-[.is-user]:rounded-none group-[.is-user]:bg-transparent group-[.is-user]:px-0 group-[.is-user]:py-0 group-[.is-user]:text-chat-user">
          {images.length > 0 && (
            <div className="grid grid-cols-2 gap-1.5">
              {images.map((img, i) =>
                img.type === "file" ? (
                  <img
                    key={i}
                    src={img.url}
                    alt={img.filename ?? "Shared photo"}
                    className={
                      images.length === 1
                        ? "col-span-2 max-h-72 rounded-2xl object-cover"
                        : "aspect-square rounded-xl object-cover"
                    }
                  />
                ) : null,
              )}
            </div>
          )}
          {media.map((m, i) => {
            if (m.type !== "file") return null;
            const isVideo = m.mediaType.startsWith("video/");
            if (m.url && isVideo) {
              return (
                <video
                  key={i}
                  src={m.url}
                  controls
                  playsInline
                  className="max-h-72 w-full rounded-2xl"
                />
              );
            }
            return (
              <div
                key={i}
                className="flex flex-col gap-2 rounded-xl bg-primary-foreground/10 px-3 py-2 text-xs"
              >
                <span className="flex items-center gap-2">
                  {isVideo ? (
                    <Film className="size-4 shrink-0" />
                  ) : (
                    <Music className="size-4 shrink-0" />
                  )}
                  <span className="truncate">{m.filename ?? (isVideo ? "Video" : "Audio")}</span>
                </span>
                {m.url && !isVideo && (
                  <audio src={m.url} controls className="h-9 w-full min-w-52" />
                )}
              </div>
            );
          })}
          {docs.map((d, i) =>
            d.type === "data-attachment" ? (
              <div
                key={i}
                className="flex items-center gap-2 rounded-xl bg-primary-foreground/10 px-3 py-2 text-xs"
              >
                {d.data.kind === "json" ? (
                  <FileJson className="size-4 shrink-0" />
                ) : (
                  <FileText className="size-4 shrink-0" />
                )}
                <span className="truncate">{d.data.name}</span>
              </div>
            ) : null,
          )}
          {text && (
            <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{text}</p>
          )}
        </MessageContent>
        <MessageActions className="ml-auto mt-1 text-muted-foreground">
          <MessageAction tooltip="Edit message" label="Edit message" disabled={busy} onClick={() => onEdit(message)}><Pencil className="size-3.5" /></MessageAction>
          <MessageAction tooltip="Cherish moment" label="Cherish moment" disabled={busy} onClick={() => onBookmark(message)}><Bookmark className="size-3.5" /></MessageAction>
        </MessageActions>
      </Message>
    );
  }

  const text = stripRawHtml(textOf(message));
  const sources = message.parts.find((p) => p.type === "data-sources");
  const searchHint = message.parts.find((p) => p.type === "data-searchHint");
  if (!text && !searchHint) return null;

  return (
    <Message from="assistant" className="pi-message w-full max-w-full">
      <MessageContent className="w-full overflow-visible">
        {sources && sources.type === "data-sources" && (
          <div className="mb-2.5 flex flex-col items-start gap-1.5">
            <button
              type="button"
              onClick={() => setSourcesOpen((value) => !value)}
              aria-expanded={sourcesOpen}
              className="flex items-center gap-1.5 rounded-full bg-accent/70 px-3 py-1 text-xs text-accent-foreground transition-colors hover:bg-accent"
            >
              <Globe className="size-3.5" />
              <span>🔍 Researched via Google Search</span>
              <ChevronDown
                className={`size-3.5 transition-transform ${sourcesOpen ? "rotate-180" : ""}`}
              />
            </button>
            {sourcesOpen && (
              <div className="flex w-full flex-col gap-2 rounded-2xl border border-border/60 bg-background/60 px-3 py-2.5 text-xs text-muted-foreground">
                {sources.data.results.length > 0 ? (
                  <ul className="flex flex-col gap-1.5">
                    {sources.data.results.map((r) => (
                      <li key={r.url} className="min-w-0">
                        <a
                          href={r.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={r.title}
                          className="block truncate text-foreground/90 underline-offset-2 hover:underline"
                        >
                          {r.title}
                        </a>
                        <span className="text-[0.7rem] text-muted-foreground">{r.source}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <span>No websites could be read this time.</span>
                )}
                {sources.data.query.trim() && (
                  <a
                    href={googleSearchUrl(sources.data.query)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-fit text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                  >
                    🔍 View Live on Google
                  </a>
                )}
              </div>
            )}
          </div>
        )}
        {text && (
          <div className="pi-prose pi-voice text-chat-ink [&_li]:my-1.5 [&_p]:my-[1.1em] [&_ol]:my-[1.1em] [&_ul]:my-[1.1em]">
            <MessageResponse isAnimating={streaming}>{text}</MessageResponse>
          </div>
        )}
        {searchHint && searchHint.type === "data-searchHint" && !searchOn && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onEnableSearch(message.id)}
            className="mt-2 flex w-fit items-center gap-1.5 rounded-full border border-primary/30 bg-pi-card px-3 py-1.5 text-xs text-foreground shadow-soft transition-colors hover:bg-accent disabled:opacity-60"
          >
            🌐 Turn On Google Search &amp; Research
          </button>
        )}
        {!streaming && (
          <MessageActions className="-ml-1.5 mt-2 text-muted-foreground">
            <MessageAction tooltip="Edit reply" label="Edit reply" disabled={busy} onClick={() => onEdit(message)}><Pencil className="size-4" /></MessageAction>
            <MessageAction tooltip="Cherish moment" label="Cherish moment" disabled={busy} onClick={() => onBookmark(message)}><Bookmark className="size-4" /></MessageAction>
            <MessageAction
              tooltip={copied ? "Copied" : "Copy"}
              label="Copy"
              onClick={() => {
                void navigator.clipboard.writeText(text);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
            </MessageAction>
            {canRegenerate && (
              <MessageAction
                tooltip="Regenerate"
                label="Regenerate response"
                onClick={onRegenerate}
              >
                <RotateCcw className="size-4" />
              </MessageAction>
            )}
            {canSpeak() && (
              <MessageAction
                tooltip={speaking ? "Stop reading" : "Read aloud"}
                label={speaking ? "Stop reading" : "Read aloud"}
                aria-pressed={speaking}
                onClick={() => {
                  if (speaking) {
                    stopRef.current?.();
                    setSpeaking(false);
                    return;
                  }
                  setSpeaking(true);
                  stopRef.current = speak(text, () => {
                    stopRef.current = null;
                    setSpeaking(false);
                  });
                }}
              >
                {speaking ? (
                  <Square className="size-3.5 fill-current" />
                ) : (
                  <Volume2 className="size-4" />
                )}
              </MessageAction>
            )}
          </MessageActions>
        )}
      </MessageContent>
    </Message>
  );
});
