import {
  Check,
  Bookmark,
  Pencil,
  Copy,
  FileCode2,
  FileJson,
  FileText,
  Film,
  Music,
  RotateCcw,
  Square,
  Volume2,
} from "lucide-react";
import { memo, useEffect, useRef, useState, type RefObject } from "react";

import {
  Message,
  MessageAction,
  MessageActions,
  MessageContent,
  MessageResponse,
} from "@/components/ai-elements/message";
import { canSpeak, speak } from "@/lib/pi/speech";
import { cn } from "@/lib/utils";
import { cleanReplyText, stripRawHtml } from "@/lib/pi/search";
import { fileBadge } from "@/lib/pi/attachments";
import type { AttachmentData, PiUIMessage } from "@/lib/pi/types";

import { PiReflectionPill } from "./PiReflectionPill";

function textOf(message: PiUIMessage) {
  return message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
}

/** Clean styled preview box for an attached document, markdown or code file. */
function AttachmentPreviewBox({ data }: { data: AttachmentData }) {
  const badge = fileBadge(data.name, data.sourceType ?? "");
  const isJson = badge === "JSON";
  const isCode = badge === "Code";
  const meta = [
    `${data.characters?.length ? `${data.characters.length} names · ` : ""}${data.text.length.toLocaleString()} characters readable`,
    data.pages ? `${data.pages} pages` : "",
    data.preview ? "excerpt shown" : "complete text",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="overflow-hidden rounded-2xl border border-sanctuary-gold/20 bg-surface/80 shadow-sm">
      <div className="flex items-center gap-2 border-b border-sanctuary-gold/15 px-3 py-2">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
          {isCode ? (
            <FileCode2 className="size-4" />
          ) : isJson ? (
            <FileJson className="size-4" />
          ) : (
            <FileText className="size-4" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium text-foreground">{data.name}</p>
          <p className="text-[0.6rem] uppercase tracking-[0.12em] text-muted-foreground">
            {badge} preview
          </p>
        </div>
      </div>
      {data.text.trim() && (
        <pre className="pi-scroll-surface max-h-56 overflow-auto whitespace-pre-wrap break-words px-3 py-2 font-mono text-[0.72rem] leading-5 text-foreground/80 [overflow-wrap:anywhere]">
          {data.text.trim()}
        </pre>
      )}
      {meta && (
        <div className="border-t border-sanctuary-gold/10 px-3 py-1.5 text-[0.62rem] text-muted-foreground">
          {meta} · saved safely in Memory Vault
        </div>
      )}
    </div>
  );
}

/** Clear inline editor shown right on the message, with no browser popup. */
function InlineMessageEditor({
  initialText,
  role,
  onSave,
  onCancel,
  editInputRef,
}: {
  initialText: string;
  role: "user" | "assistant";
  onSave: (text: string) => Promise<void>;
  onCancel: () => void;
  editInputRef?: RefObject<HTMLTextAreaElement | null> | undefined;
}) {
  const [draft, setDraft] = useState(initialText);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const localInputRef = useRef<HTMLTextAreaElement>(null);
  const inputRef = editInputRef ?? localInputRef;

  useEffect(() => {
    setDraft(initialText);
    setError("");
    setSaving(false);
    const frame = window.requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input) return;
      input.focus({ preventScroll: true });
      const end = input.value.length;
      input.setSelectionRange(end, end);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [initialText]);

  const save = async () => {
    const value = draft.trim();
    if (!value || saving) return;
    setSaving(true);
    setError("");
    try {
      await onSave(value);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Please retry.");
      setSaving(false);
    }
  };

  return (
    <div
      className="pi-inline-editor"
      role="group"
      aria-label={role === "user" ? "Edit your message" : "Edit Pi's reply"}
    >
      <textarea
        ref={inputRef}
        aria-label="Edit message text"
        className="pi-inline-edit-box pi-scroll-surface"
        value={draft}
        rows={Math.min(8, Math.max(2, draft.split("\n").length))}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !saving) {
            event.preventDefault();
            onCancel();
          }
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !saving) {
            event.preventDefault();
            void save();
          }
        }}
      />
      {error && (
        <p role="alert" className="pi-inline-edit-error">
          {error}
        </p>
      )}
      <div className="pi-inline-edit-actions">
        <button
          type="button"
          className="pi-edit-btn pi-edit-btn-save"
          disabled={saving || !draft.trim()}
          onClick={() => void save()}
        >
          {saving
            ? role === "user"
              ? "Sending…"
              : "Saving…"
            : role === "user"
              ? "Save & Send"
              : "Save"}
        </button>
        <button
          type="button"
          className="pi-edit-btn pi-edit-btn-cancel"
          disabled={saving}
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

export const MessageView = memo(function MessageView({
  message,
  streaming,
  canRegenerate,
  onRegenerate,
  onEdit,
  editing = false,
  onEditSave,
  onEditCancel,
  onBookmark,
  busy,
  unfold = false,
  editInputRef,
}: {
  message: PiUIMessage;
  streaming: boolean;
  canRegenerate: boolean;
  onRegenerate: () => void;
  onEdit: (message: PiUIMessage) => void;
  editing?: boolean;
  onEditSave: (messageId: string, text: string) => Promise<void>;
  onEditCancel: () => void;
  onBookmark: (message: PiUIMessage) => void;
  busy: boolean;
  unfold?: boolean;
  editInputRef?: RefObject<HTMLTextAreaElement | null> | undefined;
}) {
  const [copied, setCopied] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const stopRef = useRef<(() => void) | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const nibRef = useRef<HTMLSpanElement>(null);
  const writing = message.role === "assistant" && streaming && !editing;

  // Stop reading aloud if this reply leaves the screen.
  useEffect(() => () => stopRef.current?.(), []);

  // Sacred golden pen: while Pi writes, a glowing golden nib glides along the newest word
  // on the page. One animation frame loop reads the last written text position and moves
  // the nib with a GPU-only transform, so nothing re-renders while words arrive.
  useEffect(() => {
    if (!writing) return;
    let active = true;
    let frame = 0;
    const placeNib = () => {
      if (!active) return;
      const body = bodyRef.current;
      const nib = nibRef.current;
      if (body && nib) {
        const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
        let last: Text | null = null;
        let node = walker.nextNode();
        while (node) {
          if ((node.textContent ?? "").trim().length > 0) last = node as Text;
          node = walker.nextNode();
        }
        if (last) {
          const length = last.textContent?.length ?? 0;
          const range = document.createRange();
          range.setStart(last, length);
          range.setEnd(last, length);
          const rect = range.getBoundingClientRect();
          const bodyRect = body.getBoundingClientRect();
          if (rect.left || rect.top) {
            const x = rect.left - bodyRect.left;
            const y = rect.top - bodyRect.top + rect.height * 0.8;
            nib.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
            nib.style.opacity = "1";
          }
        } else {
          nib.style.opacity = "0";
        }
      }
      frame = window.requestAnimationFrame(placeNib);
    };
    frame = window.requestAnimationFrame(placeNib);
    return () => {
      active = false;
      window.cancelAnimationFrame(frame);
    };
  }, [writing]);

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
    const mediaBlocks = (
      <>
        {images.length > 0 && (
            <div className="grid grid-cols-2 gap-1.5">
              {images.map((img, i) =>
                img.type === "file" ? (
                  <img
                    key={i}
                    src={img.url}
                    alt={img.filename ?? "Shared photo"}
                    loading="lazy"
                    decoding="async"
                    draggable={false}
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
            d.type === "data-attachment" ? <AttachmentPreviewBox key={i} data={d.data} /> : null,
          )}
      </>
    );

    if (editing) {
      return (
        <Message from="user" data-pi-role="user" className="pi-message ml-auto w-full max-w-[92%]">
          <MessageContent className="w-full gap-2 font-serif text-[0.95rem] leading-[1.75] group-[.is-user]:rounded-none group-[.is-user]:bg-transparent group-[.is-user]:px-0 group-[.is-user]:py-0 group-[.is-user]:text-chat-user">
            {mediaBlocks}
            <InlineMessageEditor
              initialText={text}
              role="user"
              onSave={(value) => onEditSave(message.id, value)}
              onCancel={onEditCancel}
              editInputRef={editInputRef}
            />
          </MessageContent>
        </Message>
      );
    }

    return (
      <Message from="user" data-pi-role="user" className="pi-message ml-auto max-w-[78%]">
        <MessageContent className="gap-2 font-serif text-[0.95rem] leading-[1.75] group-[.is-user]:rounded-none group-[.is-user]:bg-transparent group-[.is-user]:px-0 group-[.is-user]:py-0 group-[.is-user]:text-chat-user">
          {mediaBlocks}
          {text && (
            <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{text}</p>
          )}
        </MessageContent>
        <MessageActions className="ml-auto mt-1 text-muted-foreground">
          <MessageAction tooltip="Edit message" label="Edit message" onClick={() => onEdit(message)}><Pencil className="size-3.5" /></MessageAction>
          <MessageAction tooltip="Cherish moment" label="Cherish moment" disabled={busy} onClick={() => onBookmark(message)}><Bookmark className="size-3.5" /></MessageAction>
        </MessageActions>
      </Message>
    );
  }

  const rawText = stripRawHtml(textOf(message));
  const text = cleanReplyText(rawText);
  const hasSources = message.parts.some(
    (p) => p.type === "data-sources" && p.data.results.length > 0,
  );

  if (editing) {
    return (
      <Message from="assistant" className="pi-message w-full max-w-full">
        <MessageContent className="w-full overflow-visible">
          <InlineMessageEditor
            initialText={text || textOf(message)}
            role="assistant"
            onSave={(value) => onEditSave(message.id, value)}
            onCancel={onEditCancel}
            editInputRef={editInputRef}
          />
        </MessageContent>
      </Message>
    );
  }

  if (!text && !hasSources) return null;

  return (
    <Message
      from="assistant"
      data-pi-role="assistant"
      className={cn("pi-message w-full max-w-full", unfold && "pi-reply-unfold")}
    >
      <MessageContent className="w-full overflow-visible">
        {(text || hasSources) && <PiReflectionPill message={message} />}
        {text && (
          <div
            ref={bodyRef}
            data-pi-reply-body=""
            data-pi-writing={writing ? "true" : undefined}
            className="pi-prose pi-voice relative text-chat-ink [&_li]:my-1.5 [&_p]:my-[1.1em] [&_ol]:my-[1.1em] [&_ul]:my-[1.1em]"
          >
            <MessageResponse isAnimating={streaming}>{text}</MessageResponse>
            {writing && <span ref={nibRef} className="pi-writing-nib" aria-hidden="true" />}
          </div>
        )}
        {!streaming && (
          <MessageActions className="-ml-1.5 mt-2 text-muted-foreground">
            <MessageAction tooltip="Edit reply" label="Edit reply" onClick={() => onEdit(message)}><Pencil className="size-4" /></MessageAction>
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
