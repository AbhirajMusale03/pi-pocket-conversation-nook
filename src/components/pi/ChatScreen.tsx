import { useChat } from "@ai-sdk/react";
import { useNavigate } from "@tanstack/react-router";
import { DefaultChatTransport } from "ai";
import { nanoid } from "nanoid";
import { Archive, History, Paperclip, Plus, RotateCcw, Settings, Sparkles } from "lucide-react";
import {
  Fragment,
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
} from "react";
import { toast } from "sonner";

import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
  ScrollToBottomOnSignal,
  requestPiScrollToBottom,
} from "@/components/ai-elements/conversation";
import {
  PromptInput,
  PromptInputButton,
  PromptInputSubmit,
  PromptInputTextarea,
  usePromptInputAttachments,
  type PromptInputMessage,
} from "@/components/ai-elements/prompt-input";
import { Button } from "@/components/ui/button";
import { documentsToMemories, MAX_FILE_BYTES, processFiles, toPreview } from "@/lib/pi/attachments";
import { FRESH_PAGE_ID_PREFIX, FRESH_PAGE_LABEL, HISTORY_LIMIT, freshPageStart, isFreshPageDivider, isStaleRefusalTurn, latestUserText, stripFailedTurns, trimForRequest, type WireMessage } from "@/lib/pi/convert";
import { pullLatest } from "@/lib/pi/cloud-sync";
import { sliceSafe, stripLoneSurrogates } from "@/lib/pi/uri";
import type { LiveLocation } from "@/lib/pi/awareness";
import { requestLiveLocation } from "@/lib/pi/location-client";
import { memoryContext } from "@/lib/pi/memory-client";
import { CUSTOM_INSTRUCTIONS_MAX_CHARS } from "@/lib/pi/preferences";
import { cleanReplyText, stripRawHtml } from "@/lib/pi/search";
import {
  addMemories,
  getMemories,
  getSettings,
  isSanctuaryThread,
  isThreadArchived,
  loadDraft,
  loadMessages,
  mergeMessages,
  saveDraft,
  saveThreadMessages,
  setThreadArchived,
  startFreshSanctuaryPage,
  subscribeLocal,
  upgradeStoredInstructions,
  useSettings,
  useThreads,
} from "@/lib/pi/storage";
import type { PiUIMessage } from "@/lib/pi/types";
import { cn } from "@/lib/utils";

import { AttachmentsPreview } from "./AttachmentsPreview";
import { ChatsDrawer } from "./ChatsDrawer";
import { MessageView } from "./MessageView";
import { SanctuaryBackdrop } from './SanctuaryBackdrop';
import { SettingsDrawer } from "./SettingsDrawer";
import { Welcome } from "./Welcome";
import { LiveCall } from "./LiveCall";
import { BookmarkMoment } from "./BookmarkMoment";
import { ReminderClock } from "./DailyReminders";
import { editedConversation, makeMoment, messageText } from "@/lib/pi/moments";

function SubmitButton({
  text,
  status,
  onStop,
}: {
  text: string;
  status: ReturnType<typeof useChat>["status"];
  onStop: () => void;
}) {
  const { files } = usePromptInputAttachments();
  const busy = status === "submitted" || status === "streaming";
  return (
    <PromptInputSubmit
      status={status === "error" ? "ready" : status}
      onStop={onStop}
      disabled={!busy && !text.trim() && files.length === 0}
      className="shrink-0 rounded-full"
    />
  );
}

/** Minimum time the writing pen stays visible before Pi's reply is revealed. */
const TYPING_MIN_MS = 4000;

/** Memory vault payload: best 3 passages, up to 5,000 characters each, so Pi really remembers. */
const MEMORY_PAYLOAD_COUNT = 3;
const MEMORY_PAYLOAD_CHARS = 5_000;

/** Everything the 📎 button accepts: photos, audio, video, PDFs, text, markdown, JSON and code files. */
const CHAT_ATTACH_ACCEPT =
  "image/*,audio/*,video/*,.pdf,.txt,.md,.markdown,.json,.js,.jsx,.ts,.tsx,.mjs,.cjs,.py,.java,.kt,.swift,.c,.h,.cpp,.hpp,.cs,.go,.rs,.rb,.php,.sh,.bash,.sql,.css,.scss,.html,.htm,.xml,.vue,.svelte,.yaml,.yml,.toml,.csv,.gradle,.dart,.lua,.r,.pl,application/pdf,application/json,text/plain,text/markdown,text/csv,application/javascript,text/javascript,application/xml,text/html,text/css";

/** One-tap attach button in the composer bar (📎): photos and files. */
function AttachButton() {
  const { files, add, openFileDialog, fileInputRef } = usePromptInputAttachments();
  // Own hidden file input with an explicit useRef, so the APK WebView opens the
  // system photos/document picker straight from the tap gesture.
  const nativeInputRef = useRef<HTMLInputElement | null>(null);

  const openPicker = useCallback(() => {
    const input = nativeInputRef.current ?? fileInputRef.current;
    if (!input) {
      openFileDialog();
      return;
    }
    // Clear any previous pick so choosing the same file again still fires change.
    input.value = "";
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
    <Fragment>
      <PromptInputButton
        type="button"
        aria-label="Attach photo or file"
        title="Attach photo, text, code or PDF file"
        onClick={(event) => {
          event.stopPropagation();
          openPicker();
        }}
        className="relative shrink-0 cursor-pointer touch-manipulation select-none rounded-full text-foreground/80 transition-transform duration-200 ease-out hover:text-foreground active:scale-90"
      >
        <Paperclip className="size-4" />
        {files.length > 0 && (
          <span className="pointer-events-none absolute -right-0.5 -top-0.5 grid size-3.5 place-items-center rounded-full bg-sanctuary-gold text-[0.55rem] font-bold text-[#1B1503]">
            {files.length}
          </span>
        )}
      </PromptInputButton>
      {/* Visually hidden, not display:none, so Android WebView can open the picker. */}
      <input
        ref={nativeInputRef}
        type="file"
        accept={CHAT_ATTACH_ACCEPT}
        multiple
        onChange={handlePicked}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-pi-native-file-input=""
      />
    </Fragment>
  );
}

/** True when a reply begins with an HTML document marker instead of real words. */
function isRawHtmlReply(text: string): boolean {
  return /^[\uFEFF\s]*(?:<!doctype\s+html\b|<html[\s>])/i.test(text ?? "");
}

/** Drops any assistant text that is a raw HTML page, with no scripted replacement copy. */
function sanitizeReplyMessage(message: PiUIMessage): PiUIMessage {
  if (message.role !== "assistant") return message;
  let changed = false;
  const parts = message.parts.map((part) => {
    if (part.type !== "text" || !isRawHtmlReply(part.text)) return part;
    changed = true;
    return { ...part, text: "" };
  });
  return changed ? { ...message, parts } : message;
}

/** Returns the index right after the next word (including trailing space) in `text`. */
function nextWordEnd(text: string, from: number): number {
  let index = from;
  const length = text.length;
  while (index < length) {
    const code = text.charCodeAt(index);
    if (code > 32 && code !== 160 && code !== 0x200b && code !== 0xfeff) break;
    index++;
  }
  while (index < length) {
    const code = text.charCodeAt(index);
    if (code <= 32 || code === 160 || code === 0x200b || code === 0xfeff) break;
    index++;
  }
  return index;
}

/**
 * Reveals streamed reply text word by word on animation frames.
 * Network tokens may arrive in bursts; this smooths them into steady, 120 FPS word flow.
 */
function useWordByWordReveal(fullText: string, active: boolean): string {
  const [visible, setVisible] = useState(fullText);
  const fullRef = useRef(fullText);
  const visibleRef = useRef(fullText);
  const activeRef = useRef(active);
  fullRef.current = fullText;
  activeRef.current = active;

  useEffect(() => {
    if (!active) {
      visibleRef.current = fullRef.current;
      setVisible(fullRef.current);
      return;
    }
    let frame = 0;
    const tick = () => {
      const target = fullRef.current;
      let current = visibleRef.current;
      if (!target.startsWith(current)) {
        current = "";
        visibleRef.current = "";
      }
      if (activeRef.current && current.length < target.length) {
        const backlog = target.length - current.length;
        const words = backlog > 160 ? 8 : backlog > 64 ? 4 : backlog > 24 ? 2 : 1;
        let end = current.length;
        for (let n = 0; n < words && end < target.length; n++) {
          end = nextWordEnd(target, end);
        }
        const next = target.slice(0, end);
        visibleRef.current = next;
        setVisible(next);
      } else if (!activeRef.current && current !== target) {
        visibleRef.current = target;
        setVisible(target);
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [active]);

  return active ? visible : fullText;
}

/** Serene floating golden open book + gliding writing quill, bathed in a soft cosmic aura. */
const TypingIndicator = memo(function TypingIndicator({ leaving }: { leaving: boolean }) {
  const label = "Pi is weaving his thoughts into words...";
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      className={cn("pi-typing", leaving && "pi-typing-leaving")}
    >
      <span className="pi-typing-emblem" aria-hidden="true">
        <span className="pi-typing-halo" />
        <svg className="pi-book-svg" viewBox="0 0 72 54" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <radialGradient id="pi-book-aura" cx="50%" cy="52%" r="52%">
              <stop offset="0%" stopColor="#FFE9A8" stopOpacity="0.55" />
              <stop offset="45%" stopColor="#FFD700" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#FFD700" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="pi-book-page" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FFF4CC" stopOpacity="0.96" />
              <stop offset="100%" stopColor="#F5C767" stopOpacity="0.86" />
            </linearGradient>
            <linearGradient id="pi-book-ink" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FFF9E3" />
              <stop offset="100%" stopColor="#FFD700" />
            </linearGradient>
          </defs>
          <ellipse cx="36" cy="29" rx="34" ry="25" fill="url(#pi-book-aura)" className="pi-book-glow" />
          <g className="pi-book-pages">
            <path
              d="M8 15 C16 10.5 25 10.5 33 15 L33 40 C25 35.5 16 35.5 8 40 Z"
              fill="url(#pi-book-page)"
              stroke="#FFD700"
              strokeWidth="1.1"
              strokeLinejoin="round"
            />
            <path
              d="M64 15 C56 10.5 47 10.5 39 15 L39 40 C47 35.5 56 35.5 64 40 Z"
              fill="url(#pi-book-page)"
              stroke="#FFD700"
              strokeWidth="1.1"
              strokeLinejoin="round"
            />
            <path d="M36 13.5 L36 40" stroke="#FFC83D" strokeWidth="1.4" strokeLinecap="round" />
            {/* Faint handwritten script waiting on the pages. */}
            <g className="pi-book-script" fill="none" stroke="#7A5512" strokeWidth="0.9" strokeLinecap="round">
              <path d="M11 20 C18 17.5 24 17.5 29.5 20" />
              <path d="M11 25 C18 22.5 24 22.5 29.5 25" />
              <path d="M11 30 C18 27.5 24 27.5 29.5 30" />
              <path d="M42.5 20 C48 17.5 54 17.5 61 20" />
              <path d="M42.5 25 C48 22.5 54 22.5 61 25" />
              <path d="M42.5 30 C48 27.5 54 27.5 61 30" />
            </g>
            {/* Glowing golden scripture traced line by line by the sacred quill. */}
            <g className="pi-book-lines" fill="none" stroke="#FFB21F" strokeWidth="1.15" strokeLinecap="round">
              <path d="M11 20 C18 17.5 24 17.5 29.5 20" className="pi-book-line pi-book-line-1" />
              <path d="M11 25 C18 22.5 24 22.5 29.5 25" className="pi-book-line pi-book-line-2" />
              <path d="M11 30 C18 27.5 24 27.5 29.5 30" className="pi-book-line pi-book-line-3" />
              <path d="M42.5 20 C48 17.5 54 17.5 61 20" className="pi-book-line pi-book-line-4" />
              <path d="M42.5 25 C48 22.5 54 22.5 61 25" className="pi-book-line pi-book-line-5" />
              <path d="M42.5 30 C48 27.5 54 27.5 61 30" className="pi-book-line pi-book-line-6" />
            </g>
            <g className="pi-book-traces" fill="none" stroke="#FFF0B8" strokeWidth="2.6" strokeLinecap="round">
              <path d="M11 20 C18 17.5 24 17.5 29.5 20" className="pi-book-line pi-book-trace-glow pi-book-line-1" />
              <path d="M11 25 C18 22.5 24 22.5 29.5 25" className="pi-book-line pi-book-trace-glow pi-book-line-2" />
              <path d="M11 30 C18 27.5 24 27.5 29.5 30" className="pi-book-line pi-book-trace-glow pi-book-line-3" />
              <path d="M42.5 20 C48 17.5 54 17.5 61 20" className="pi-book-line pi-book-trace-glow pi-book-line-4" />
              <path d="M42.5 25 C48 22.5 54 22.5 61 25" className="pi-book-line pi-book-trace-glow pi-book-line-5" />
              <path d="M42.5 30 C48 27.5 54 27.5 61 30" className="pi-book-line pi-book-trace-glow pi-book-line-6" />
            </g>
          </g>
          <g className="pi-book-dust">
            <circle cx="15" cy="14" r="1.1" className="pi-book-spark pi-book-spark-1" fill="#FFF3C4" />
            <circle cx="55" cy="12" r="0.9" className="pi-book-spark pi-book-spark-2" fill="#FFD700" />
            <circle cx="46" cy="42" r="1" className="pi-book-spark pi-book-spark-3" fill="#FFE9A8" />
            <circle cx="24" cy="44" r="0.8" className="pi-book-spark pi-book-spark-2" fill="#FFD700" />
            <circle cx="8" cy="27" r="0.75" className="pi-book-spark pi-book-spark-4" fill="#FFF3C4" />
            <circle cx="65" cy="34" r="0.8" className="pi-book-spark pi-book-spark-4" fill="#FFE9A8" />
            <g transform="translate(36 7)">
              <path d="M0 -3.1 Q0.6 -0.6 3.1 0 Q0.6 0.6 0 3.1 Q-0.6 0.6 -3.1 0 Q-0.6 -0.6 0 -3.1 Z" className="pi-book-spark pi-book-spark-1" fill="#FFF6D8" />
            </g>
            <g transform="translate(63 16)">
              <path d="M0 -2.4 Q0.5 -0.5 2.4 0 Q0.5 0.5 0 2.4 Q-0.5 0.5 -2.4 0 Q-0.5 -0.5 0 -2.4 Z" className="pi-book-spark pi-book-spark-3" fill="#FFD700" />
            </g>
            <g transform="translate(10 42)">
              <path d="M0 -2.2 Q0.45 -0.45 2.2 0 Q0.45 0.45 0 2.2 Q-0.45 0.45 -2.2 0 Q-0.45 -0.45 0 -2.2 Z" className="pi-book-spark pi-book-spark-2" fill="#FFE9A8" />
            </g>
          </g>
          <g className="pi-book-pen">
            <circle cx="33.4" cy="25.2" r="3.4" fill="url(#pi-book-aura)" className="pi-book-nib-glow" />
            {/* Sacred golden quill feather. */}
            <path
              d="M48 4.5 C53 5 55 9.5 50.5 15 C47.8 18.3 44.2 21 40.8 22.8 L39 20.4 C42.6 17.4 45 13.8 45.8 9.8 C46.3 7.2 46.8 5.6 48 4.5 Z"
              fill="url(#pi-book-ink)"
              stroke="#FFD700"
              strokeWidth="0.8"
              strokeLinejoin="round"
            />
            <path d="M43.4 7.4 C47.2 9 48.6 12.4 46.2 16.2" fill="none" stroke="#FFF6D8" strokeWidth="0.55" strokeLinecap="round" opacity="0.8" />
            <path d="M45 12.6 C46.1 13.2 47 14.2 47.6 15.4" fill="none" stroke="#B8862B" strokeWidth="0.45" strokeLinecap="round" opacity="0.7" />
            <path
              d="M45 7 C43.2 11.6 40 16.4 36.2 20.8 C35 22.2 34 23.7 33.4 25.2"
              fill="none"
              stroke="#FFE9A8"
              strokeWidth="1"
              strokeLinecap="round"
            />
            <path d="M33.4 25.2 L35.4 28.6 L31.9 28.1 Z" fill="#B8862B" stroke="#FFD700" strokeWidth="0.5" strokeLinejoin="round" />
            <circle className="pi-book-ripple" cx="33.4" cy="25.6" r="2.2" stroke="#FFE9A8" strokeWidth="0.8" fill="none" />
          </g>
        </svg>
      </span>
      <span className="pi-typing-words">
        <p className="pi-typing-text pi-book-caption">{label}</p>
        <span className="pi-typing-shimmer pi-book-caption" aria-hidden="true">{label}</span>
      </span>
    </div>
  );
});

type ChatComposerHandle = {
  setText: (value: string) => void;
};

/**
 * Isolated composer: "Talk to Pi…" keystrokes update only this component, so the message list,
 * backdrop and typing indicator never re-render while Abhiraj types.
 */
const ChatComposer = memo(
  forwardRef<
    ChatComposerHandle,
    {
      threadId: string;
      keyboardOffset: number;
      busy: boolean;
      status: ReturnType<typeof useChat>["status"];
      onSend: (message: PromptInputMessage) => Promise<boolean>;
      onStop: () => void;
    }
  >(function ChatComposer(
    { threadId, keyboardOffset, busy, status, onSend, onStop },
    ref,
  ) {
    const [text, setText] = useState(() => loadDraft(threadId));
    const textRef = useRef(text);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const lastHeightRef = useRef(0);
    const measureFrameRef = useRef<number | null>(null);

    const updateText = useCallback((value: string) => {
      textRef.current = value;
      setText(value);
    }, []);

    useImperativeHandle(ref, () => ({ setText: updateText }), [updateText]);

    useEffect(() => {
      const timer = window.setTimeout(() => saveDraft(threadId, text), 250);
      return () => window.clearTimeout(timer);
    }, [text, threadId]);

    useEffect(() => () => {
      if (measureFrameRef.current !== null) window.cancelAnimationFrame(measureFrameRef.current);
    }, []);

    // Never auto-focus or reopen the mobile keyboard: the box stays inert until Abhiraj taps it.
    const handleSubmit = useCallback(
      async (message: PromptInputMessage) => {
        const accepted = await onSend(message);
        if (!accepted) return;
        // Close the keyboard immediately on Send so it stays down while Pi writes.
        textareaRef.current?.blur();
        // Keep any new words typed while files were preparing; otherwise clear the sent text.
        if (textRef.current === message.text) {
          textRef.current = "";
          setText("");
          saveDraft(threadId, "");
        }
      },
      [onSend, threadId],
    );

    return (
      <div
        className="pi-sacred-composer px-3 pt-1.5 sm:px-6"
        style={{ transform: `translate3d(0, -${keyboardOffset}px, 0)` }}
      >
        <div className="mx-auto w-full max-w-[720px]">
          <PromptInput
            onSubmit={handleSubmit}
            accept={CHAT_ATTACH_ACCEPT}
            multiple
            globalDrop
            maxFileSize={MAX_FILE_BYTES}
            onError={(error) => toast.error(error.message)}
            className="min-w-0 [&_[data-slot=input-group]]:flex-row [&_[data-slot=input-group]]:flex-wrap [&_[data-slot=input-group]]:items-center [&_[data-slot=input-group]]:gap-1 [&_[data-slot=input-group]]:rounded-full [&_[data-slot=input-group]]:border-sanctuary-gold/25 [&_[data-slot=input-group]]:bg-background [&_[data-slot=input-group]]:px-1.5 [&_[data-slot=input-group]]:py-1 [&_[data-slot=input-group]]:shadow-none"
          >
            <AttachmentsPreview />
            <AttachButton />
            <PromptInputTextarea
              ref={textareaRef}
              rows={1}
              placeholder="Talk to Pi…"
              value={text}
              onChange={(event) => {
                updateText(event.currentTarget.value);
                // Batch the height read and scroll re-anchor into one animation frame, so typing
                // never forces a layout read and a scroll write in the same event.
                if (measureFrameRef.current === null) {
                  measureFrameRef.current = window.requestAnimationFrame(() => {
                    measureFrameRef.current = null;
                    const input = textareaRef.current;
                    if (!input) return;
                    const height = input.scrollHeight;
                    if (height !== lastHeightRef.current) {
                      lastHeightRef.current = height;
                      requestPiScrollToBottom();
                    }
                  });
                }
              }}
              className="min-h-9 max-h-32 flex-1 px-3 py-1.5 text-[0.95rem] leading-6"
            />
            <SubmitButton
              text={text}
              status={busy && status === "ready" ? "submitted" : status}
              onStop={onStop}
            />
          </PromptInput>
        </div>
      </div>
    );
  }),
);

/** Removes prior failed/empty error turns from the live chat state before a retry or new send. */
function cleanPiMessages(messages: PiUIMessage[]): PiUIMessage[] {
  return stripFailedTurns(messages as unknown as WireMessage[]) as unknown as PiUIMessage[];
}

/** Sends the full clean thread (every genuine message) and keeps the newest image as multimodal content for vision. */
function compactWireMessages(messages: WireMessage[], limit: number): WireMessage[] {
  const recent = stripFailedTurns(messages).filter((message) => !isStaleRefusalTurn(message)).slice(-limit);
  const merged: WireMessage[] = [];
  recent.forEach((message, index) => {
    const fromEnd = recent.length - 1 - index;
    const isLatest = fromEnd === 0;
    // Keep his full words and clean assistant context; only very old assistant turns are trimmed.
    const cap = isLatest ? Number.POSITIVE_INFINITY : message.role === "user" ? Number.POSITIVE_INFINITY : 2400;
    const parts = message.parts.map((part) => {
      if (part.type === "text" && typeof part["text"] === "string") {
        // Strip lone surrogates and never slice an emoji pair in half, so the
        // request body can never contain broken URI text.
        const safe = stripLoneSurrogates(part["text"]);
        const text = safe.length > cap ? `${sliceSafe(safe, cap)}…` : safe;
        return { ...part, text };
      }
      // Keep files on the newest message (photos reach vision models); older media becomes a short note.
      if (part.type === "data-attachment") return part;
      if (isLatest && part.type === "file") return part;
      return { type: "text", text: "[shared a photo or file earlier]" };
    });
    const clean = { ...message, parts } as WireMessage;
    const prev = merged[merged.length - 1];
    if (prev && prev.role === clean.role) {
      if (clean.role === "assistant") {
        merged[merged.length - 1] = clean;
      } else {
        merged[merged.length - 1] = {
          ...prev,
          parts: [...prev.parts, { type: "text", text: "\n" }, ...clean.parts],
        } as WireMessage;
      }
      return;
    }
    merged.push(clean);
  });
  return merged;
}

async function piSinglePacketFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  // Up to 3 silent background retries for transient mobile/tablet network hiccups.
  const RETRY_DELAYS = [600, 1400, 2400];
  const CLIENT_TIMEOUT_MS = 45000;
  const RETRY_STATUSES = new Set([499, 502, 503]);
  const isTimeoutError = (error: unknown) => error instanceof Error && error.name === "TimeoutError";
  let lastError: unknown;
  for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS[attempt - 1]));
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(new Error("timeout")), CLIENT_TIMEOUT_MS);
    const externalSignal = init?.signal ?? null;
    const onExternalAbort = () => controller.abort(externalSignal?.reason);
    externalSignal?.addEventListener("abort", onExternalAbort, { once: true });
    const cleanup = () => {
      window.clearTimeout(timeoutId);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    };
    try {
      const response = await fetch(input, { ...init, signal: controller.signal });
      if (!response.ok) {
        lastError = new Error(`HTTP ${response.status}`);
        cleanup();
        if (!RETRY_STATUSES.has(response.status)) throw lastError;
        continue;
      }
      const contentType = response.headers.get("content-type") ?? "";
      if (contentType.includes("application/json")) {
        const json = (await response.json()) as Record<string, unknown>;
        cleanup();
        const text =
          (typeof json["reply"] === "string" && json["reply"]) ||
          (typeof json["text"] === "string" && json["text"]) ||
          (typeof json["content"] === "string" && json["content"]) ||
          (typeof json["message"] === "string" && json["message"]) ||
          "";
        // A 200 packet with no reply text (e.g. every live provider was busy) is
        // treated as transient, so the retry loop runs quietly in the background.
        // The server's short reason, when present, is shown in the error subtitle.
        if (!text) {
          const rawError = typeof json["error"] === "string" ? json["error"].trim() : "";
          // Never surface a raw URI/encoding error to Abhiraj.
          const serverError = /uri\s*malformed|urierror|decodeuri|encodeuri/i.test(rawError)
            ? "Connection failed. Something in this message could not be read — please try again."
            : rawError;
          lastError = new Error(serverError || "Connection failed.");
          if (externalSignal?.aborted) throw lastError;
          continue;
        }
        const id =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : String(Date.now());
        const sse = [
          `data: ${JSON.stringify({ type: "start" })}`,
          `data: ${JSON.stringify({ type: "text-start", id })}`,
          `data: ${JSON.stringify({ type: "text-delta", id, delta: text })}`,
          `data: ${JSON.stringify({ type: "text-end", id })}`,
          `data: ${JSON.stringify({ type: "finish" })}`,
        ]
          .map((line) => line + "\n\n")
          .join("");
        return new Response(sse, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      }
      cleanup();
      return response;
    } catch (error) {
      cleanup();
      if (externalSignal?.aborted) {
        throw isTimeoutError(error) ? error : error instanceof Error ? error : new Error("aborted");
      }
      lastError = error;
      // Network failures (Failed to fetch, dropped mobile data) retry silently.
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Connection failed.");
}

export default function ChatScreen({ threadId }: { threadId: string }) {
  const navigate = useNavigate();
  const settings = useSettings();
  const threads = useThreads();
  const [initialMessages] = useState(() => loadMessages(threadId));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatsOpen, setChatsOpen] = useState(false);
  const [callOpen, setCallOpen] = useState(false);
  const [editing, setEditing] = useState<PiUIMessage | null>(null);
  // Latest edit state for event listeners that outlive one render (keyboard sync, scroll lock).
  const editingRef = useRef(editing);
  editingRef.current = editing;
  const editInputRef = useRef<HTMLTextAreaElement | null>(null);
  const [bookmark, setBookmark] = useState<PiUIMessage | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  const [holdReply, setHoldReply] = useState(false);
  const dirty = useRef(false);
  const holdTimerRef = useRef<number | null>(null);
  const composerRef = useRef<ChatComposerHandle>(null);
  const locationRef = useRef<LiveLocation | null>(null);
  // Auto-scroll state: locked means the view stays exactly where it is. The only motion is one
  // smooth eased glide that reveals the opening lines of a new reply, then holds still.
  const autoScrollLockedRef = useRef(false);
  const openingFrameRef = useRef<number | null>(null);
  const startedReplyIdRef = useRef<string | null>(null);
  // True only after a message was sent, edited or regenerated on this device.
  const localTurnRef = useRef(false);
  const releaseAutoScroll = useCallback(() => {
    if (openingFrameRef.current !== null) {
      window.cancelAnimationFrame(openingFrameRef.current);
      openingFrameRef.current = null;
    }
    autoScrollLockedRef.current = false;
    startedReplyIdRef.current = null;
  }, []);

  const centerEditBox = useCallback(() => {
    const input = editInputRef.current;
    if (!input) return;
    const box = input.closest<HTMLElement>(".pi-inline-editor") ?? input;
    box.scrollIntoView({ behavior: "smooth", block: "center" });
    input.focus({ preventScroll: true });
  }, []);

  const openSettings = useCallback(() => setSettingsOpen(true), []);

  // Keep "Pi is typing" on screen for at least 4 full seconds after Abhiraj sends.
  const holdReplyForSacredPause = useCallback(() => {
    setHoldReply(true);
    if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null;
      setHoldReply(false);
    }, TYPING_MIN_MS);
  }, []);

  useEffect(() => () => {
    if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
  }, []);

  const transport = useMemo(
    () =>
      new DefaultChatTransport<PiUIMessage>({
        api: "/api/chat",
        fetch: piSinglePacketFetch,
        prepareSendMessagesRequest: async ({ id, messages }) => {
          const current = getSettings();
          // Only the chapter below the newest ✨ Fresh Page divider is sent to /api/chat.
          const activeMessages = freshPageStart(messages);
          const wireMessages = compactWireMessages(trimForRequest(activeMessages), HISTORY_LIMIT);
          const query = latestUserText(wireMessages);
          const saved = getMemories();
          const relevantMemories = await memoryContext(saved, query);
          // Send the best-matching memory passages (with full section text) and up to two
          // saved photos that fit this message. The server keeps the whole payload bounded.
          const styleImages: string[] = [];
          const memoryImages = relevantMemories
            .map((memory) => memory.image)
            .filter((image): image is string => Boolean(image))
            .slice(0, 2);
          return {
            body: {
              id,
              messages: wireMessages,
              mode: "thinking",
              stream: false,
              singlePacket: true,
              responseType: "json",
              memories: relevantMemories.slice(0, MEMORY_PAYLOAD_COUNT).map((memory) => ({
                name: String(memory.name ?? "").slice(0, 120),
                text: String(memory.text ?? "").slice(0, MEMORY_PAYLOAD_CHARS),
              })),
              instructions: String(current.instructions ?? "").slice(0, CUSTOM_INSTRUCTIONS_MAX_CHARS),
              model: current.model,
              styleImages,
              memoryImages,
              ...(current.apiKey ? { apiKey: current.apiKey } : {}),
              ...(locationRef.current ? { location: locationRef.current } : {}),
            },
          };
        },
      }),
    [],
  );

  const { messages, sendMessage, status, stop, error, regenerate, setMessages, clearError } = useChat<PiUIMessage>({
    id: threadId,
    messages: initialMessages,
    transport,
  });

  useEffect(() => {
    if (!dirty.current || status === "streaming" || messages.length === 0) return;
    try {
      saveThreadMessages(threadId, messages);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save this chat.");
    }
  }, [messages, status, threadId]);

  // Bring older saved Custom Instructions up to the latest pure-positivity rules.
  useEffect(() => {
    upgradeStoredInstructions();
  }, []);

  // Live location: gently ask the browser/WebView for GPS, resolve the readable city,
  // neighborhood/taluka, state and nearby landmarks through free reverse geocoding, and
  // fall back cleanly to the Uruli Kanchan / Baramati / Rajgurunagar home base when denied
  // or unavailable. The server repeats the lookup with a 2s cap when the label is missing.
  useEffect(() => {
    let cancelled = false;
    void requestLiveLocation()
      .then((location) => {
        if (!cancelled) locationRef.current = location;
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // Lift only the bottom composer by the exact keyboard height from the visual viewport.
  // The fixed Golden Om backdrop and stars never move, resize or jump.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    let frame = 0;
    let lastViewportHeight = viewport.height;
    let settled = false;
    const syncKeyboard = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        const keyboardOffset = Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop));
        setKeyboardOffset((current) => (Math.abs(current - keyboardOffset) > 1 ? keyboardOffset : current));
        // A real visual viewport height change (keyboard open or close) re-anchors
        // the chat smoothly. While a message is being edited, keep the edit box centered
        // and never jump to the bottom. Message widths and font sizes stay exactly the same.
        if (settled && Math.abs(viewport.height - lastViewportHeight) > 1) {
          if (editingRef.current) centerEditBox();
          else requestPiScrollToBottom();
        }
        lastViewportHeight = viewport.height;
        settled = true;
      });
    };
    syncKeyboard();
    viewport.addEventListener("resize", syncKeyboard);
    viewport.addEventListener("scroll", syncKeyboard);
    return () => {
      window.cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", syncKeyboard);
      viewport.removeEventListener("scroll", syncKeyboard);
    };
  }, [centerEditBox]);

  const handleRegenerate = useCallback(() => {
    dirty.current = true;
    localTurnRef.current = true;
    releaseAutoScroll();
    void (async () => {
      // Stop any stale stream first and clear old error flags so the fresh reply starts clean.
      if (status === "submitted" || status === "streaming") {
        await stop().catch(() => {});
      }
      // Strip prior failed/empty error turns from this existing thread before retrying.
      const cleaned = cleanPiMessages(messagesRef.current);
      if (cleaned.length !== messagesRef.current.length) setMessages(cleaned);
      clearError();
      try {
        await regenerate();
      } catch {
        clearError();
        toast.error("Take one slow breath — tap Try again and I am right here with you. 🤍");
      }
    })();
  }, [status, stop, clearError, regenerate, releaseAutoScroll, setMessages]);

  const send = useCallback(
    async ({ text: raw, files }: PromptInputMessage): Promise<boolean> => {
      const message = stripLoneSurrogates(raw.trim());
      if (!message && files.length === 0) return false;
      const hasFiles = files.length > 0;
      // Only touch state when files really need preparing, so tapping Send is instant.
      if (hasFiles) setPreparing(true);
      try {
        const { images, media, documents, errors } = await processFiles(files);
        errors.forEach((error) => toast.error(error));
        // Photos and screenshots shared in chat also stay safe in the Memory Vault,
        // so Pi can look at them again later when the talk returns to them.
        const imageMemories = images.map((image) => ({
          id: nanoid(10),
          name: image.filename ?? "Shared photo",
          kind: "text" as const,
          text: `Abhiraj shared a photo or screenshot titled "${image.filename ?? "photo"}" in chat. Pi can see it and talk about it warmly.`,
          addedAt: Date.now(),
          characters: [],
          chunks: [],
          purpose: "memory" as const,
          sourceUrl: image.url,
          sourceType: image.mediaType ?? "image/jpeg",
        }));
        if (documents.length || imageMemories.length) {
          await addMemories([...documentsToMemories(documents, () => nanoid(10)), ...imageMemories]);
          if (documents.length) {
            toast.success(
              "Your file is safely saved and every readable section is indexed. Pi will use the passages that fit your question 🌿",
            );
          }
        }
        if (!message && images.length === 0 && media.length === 0 && documents.length === 0) return false;
        // Writing in an archived chat resumes it, so live chats stay out of Archived Chats.
        if (isThreadArchived(threadId)) setThreadArchived(threadId, false);
        localTurnRef.current = true;
        dirty.current = true;
        releaseAutoScroll();
        requestPiScrollToBottom();
        // Pull the latest cloud words right before sending.
        void pullLatest();
        holdReplyForSacredPause();
        // Old threads may hold failed/empty error turns from earlier errors; strip them
        // first and clear the stale error so a new message always moves the chat forward.
        const cleaned = cleanPiMessages(messagesRef.current);
        if (cleaned.length !== messagesRef.current.length) setMessages(cleaned);
        clearError();
        void sendMessage({
          role: "user",
          parts: [
            ...images,
            ...media,
            ...documents.map((document) => ({
              type: "data-attachment" as const,
              data: toPreview(document),
            })),
            ...(message ? [{ type: "text" as const, text: message }] : documents.length ? [{ type: "text" as const, text: "Please warmly summarize these saved files point by point, with bold highlights for the characters, scenes, storylines, and emotional themes in the archive overview and excerpts." }] : []),
          ],
        });
        return true;
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Couldn't prepare that message.");
        return false;
      } finally {
        if (hasFiles) setPreparing(false);
      }
    },
    [threadId, sendMessage, holdReplyForSacredPause, releaseAutoScroll, setMessages, clearError],
  );

  const sendStarter = useCallback(
    (starter: string) => {
      void send({ text: starter, files: [] });
    },
    [send],
  );

  const busy = status === "submitted" || status === "streaming" || preparing;
  const lastMessage = messages.length > 0 ? messages[messages.length - 1] : undefined;
  // Word-by-word smoothing for the streaming reply; the stored messages stay untouched.
  const lastMessageIsStreaming = status === "streaming" && lastMessage?.role === "assistant";
  const lastMessageRawText =
    lastMessage?.role === "assistant"
      ? lastMessage.parts.map((part) => (part.type === "text" ? part.text : "")).join("")
      : "";
  const smoothedStreamText = useWordByWordReveal(lastMessageRawText, lastMessageIsStreaming);
  const displayMessages = useMemo(() => {
    const streaming = lastMessageIsStreaming && lastMessage;
    if (!streaming) return messages.map(sanitizeReplyMessage);
    const safeStreamText = isRawHtmlReply(smoothedStreamText) ? "" : smoothedStreamText;
    return messages.map((message) => {
      if (message.id !== streaming.id) return sanitizeReplyMessage(message);
      if (safeStreamText === lastMessageRawText && !isRawHtmlReply(lastMessageRawText)) {
        return sanitizeReplyMessage(message);
      }
      let inserted = false;
      const parts = message.parts.reduce<PiUIMessage["parts"]>((acc, part) => {
        if (part.type === "text") {
          if (!inserted) {
            acc.push({ ...part, text: safeStreamText });
            inserted = true;
          }
        } else {
          acc.push(part);
        }
        return acc;
      }, []);
      if (!inserted) parts.push({ type: "text", text: safeStreamText });
      return { ...message, parts };
    });
  }, [messages, lastMessageIsStreaming, lastMessage, lastMessageRawText, smoothedStreamText]);
  const lastReplyText =
    lastMessage?.role === "assistant" ? cleanReplyText(stripRawHtml(messageText(lastMessage))) : "";
  // True from the moment Abhiraj sends until the first visible word of Pi's reply.
  const awaitingReply = status === "submitted" || (status === "streaming" && lastReplyText.length === 0);
  const lastUserIndex = messages.findLastIndex((message) => message.role === "user");
  // "Pi is typing" stays at least 4 seconds; then the reply is revealed.
  const waitingForPi = awaitingReply || holdReply;
  // Short grace phase so the indicator fades softly as Pi's reply begins.
  const [typingGrace, setTypingGrace] = useState(false);
  useEffect(() => {
    if (waitingForPi) {
      setTypingGrace(true);
      return;
    }
    if (!typingGrace) return;
    const timer = window.setTimeout(() => setTypingGrace(false), 240);
    return () => window.clearTimeout(timer);
  }, [waitingForPi, typingGrace]);
  const showTyping = waitingForPi || typingGrace;
  const lastReply = messages.findLast(message => message.role === "assistant");

  // The screen stays completely still while Pi streams the reply word by word.
  // Scroll only when the keyboard moves, when Abhiraj sends or edits (never on reply tokens).
  const scrollReady = useRef(false);
  const editingId = editing?.id ?? null;
  useEffect(() => {
    if (!scrollReady.current) {
      scrollReady.current = true;
      return;
    }
    // Never scroll to the bottom while a message is being edited.
    if (editingRef.current) return;
    requestPiScrollToBottom();
  }, [keyboardOffset, messages.length]);

  // Tapping the edit pencil locks auto-scroll and smoothly centers the inline edit box,
  // then focuses its textarea so the box and keyboard sit cleanly in view.
  useEffect(() => {
    if (editingId === null) return;
    autoScrollLockedRef.current = true;
    if (openingFrameRef.current !== null) {
      window.cancelAnimationFrame(openingFrameRef.current);
      openingFrameRef.current = null;
    }
    const frame = window.requestAnimationFrame(() => centerEditBox());
    return () => window.cancelAnimationFrame(frame);
  }, [editingId, centerEditBox]);

  // Sacred Golden Grantha reading: when Pi's fresh reply finishes writing and appears, glide
  // the book gently upward just enough so the opening 8–10 lines of the reply sit comfortably
  // in view, using one smooth eased requestAnimationFrame motion with no sudden jumps. The
  // target is measured from the reply's real line height (nine lines plus a soft bottom margin),
  // so a long reply never jumps past its opening lines to the bottom. Once framed, auto-scroll
  // holds perfectly still for the rest of the message. The lock releases only when Abhiraj
  // sends, edits or regenerates.
  const OPENING_REPLY_LINES = 9;
  const OPENING_MARGIN_PX = 24;
  const OPENING_GLIDE_MS = 760;
  const statusRef = useRef(status);
  statusRef.current = status;
  const freshReplyId =
    lastMessage?.role === "assistant" && lastUserIndex < messages.length - 1 ? lastMessage.id : null;
  const freshReplyVisible =
    !holdReply && freshReplyId !== null && lastMessageRawText.length > 0 && lastReplyText.length > 0;
  useEffect(() => {
    if (!freshReplyVisible || !freshReplyId) return;
    // Only a reply to something sent on this device glides; history and remote words jump normally.
    if (!localTurnRef.current) return;
    localTurnRef.current = false;
    if (startedReplyIdRef.current === freshReplyId) return;
    startedReplyIdRef.current = freshReplyId;
    // Our eased glide owns the scroll position from here on; stick-to-bottom holds still.
    autoScrollLockedRef.current = true;
    let cancelled = false;
    let attempts = 0;
    const findSurface = () => document.querySelector<HTMLElement>(".pi-scroll-surface");
    const findReply = () => {
      const scrollElement = findSurface();
      const replies = scrollElement?.querySelectorAll<HTMLElement>('[data-pi-role="assistant"]');
      const reply = replies?.[replies.length - 1];
      return scrollElement && reply ? { scrollElement, reply } : null;
    };
    const openingHeight = (reply: HTMLElement) => {
      const body = reply.querySelector<HTMLElement>("[data-pi-reply-body]");
      const styles = body ? window.getComputedStyle(body) : null;
      const fontSize = styles ? parseFloat(styles.fontSize) || 17 : 17;
      const rawLineHeight = styles ? parseFloat(styles.lineHeight) : NaN;
      const lineHeight =
        Number.isFinite(rawLineHeight) && rawLineHeight > 0 ? rawLineHeight : fontSize * 1.75;
      return lineHeight * OPENING_REPLY_LINES;
    };
    const beginGlide = () => {
      const found = findReply();
      if (!found) {
        openingFrameRef.current = null;
        return;
      }
      const { scrollElement, reply } = found;
      const openingPx = openingHeight(reply);
      const replyHeight = reply.getBoundingClientRect().height;
      const surfaceRect = scrollElement.getBoundingClientRect();
      const replyRect = reply.getBoundingClientRect();
      const replyTop = replyRect.top - surfaceRect.top + scrollElement.scrollTop;
      // Frame the opening nine lines (or the whole reply when it is shorter) with soft breathing room.
      const sliceBottom =
        replyTop + Math.min(openingPx, Math.max(replyHeight, 1)) + OPENING_MARGIN_PX;
      const maxScroll = Math.max(0, scrollElement.scrollHeight - scrollElement.clientHeight);
      const desired = Math.min(maxScroll, sliceBottom - scrollElement.clientHeight);
      // Glide gently downward only if the opening lines are not fully in view yet.
      const start = scrollElement.scrollTop;
      const target = Math.max(start, desired);
      const distance = target - start;
      if (distance <= 1) {
        openingFrameRef.current = null;
        return;
      }
      const startedAt = performance.now();
      const glide = (now: number) => {
        if (cancelled) return;
        const element = findSurface();
        if (!element) {
          openingFrameRef.current = null;
          return;
        }
        const progress = Math.min(1, (now - startedAt) / OPENING_GLIDE_MS);
        const eased = 1 - Math.pow(1 - progress, 3);
        element.scrollTop = start + distance * eased;
        if (progress < 1) {
          openingFrameRef.current = window.requestAnimationFrame(glide);
        } else {
          element.scrollTop = target;
          openingFrameRef.current = null;
        }
      };
      openingFrameRef.current = window.requestAnimationFrame(glide);
    };
    const followOpening = () => {
      if (cancelled) return;
      const found = findReply();
      if (!found) {
        if (attempts++ < 900) openingFrameRef.current = window.requestAnimationFrame(followOpening);
        return;
      }
      const openingPx = openingHeight(found.reply);
      const replyHeight = found.reply.getBoundingClientRect().height;
      // While words still arrive, wait until the reply has grown enough to frame its opening lines.
      if (replyHeight < openingPx && statusRef.current === "streaming" && attempts++ < 900) {
        openingFrameRef.current = window.requestAnimationFrame(followOpening);
        return;
      }
      beginGlide();
    };
    openingFrameRef.current = window.requestAnimationFrame(followOpening);
    return () => {
      cancelled = true;
      if (openingFrameRef.current !== null) {
        window.cancelAnimationFrame(openingFrameRef.current);
        openingFrameRef.current = null;
      }
    };
  }, [freshReplyVisible, freshReplyId]);
  const holdStreamScroll = useCallback(
    (target: number, { scrollElement }: { scrollElement: HTMLElement; contentElement: HTMLElement }) =>
      autoScrollLockedRef.current ? scrollElement.scrollTop : target,
    [],
  );

  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  const lastStoredRef = useRef<PiUIMessage[]>(initialMessages);
  const applyStoredMessages = useCallback(() => {
    if (statusRef.current === "submitted" || statusRef.current === "streaming") return;
    const stored = loadMessages(threadId);
    if (stored === lastStoredRef.current) return;
    lastStoredRef.current = stored;
    const merged = mergeMessages(messagesRef.current, stored, true);
    if (JSON.stringify(merged) === JSON.stringify(messagesRef.current)) return;
    setMessages(merged);
    releaseAutoScroll();
    requestPiScrollToBottom("smooth");
  }, [threadId, setMessages, releaseAutoScroll]);

  // Remote messages merged into storage appear at once, and opening the chat pulls the latest.
  useEffect(() => {
    const unsubscribe = subscribeLocal(applyStoredMessages);
    void pullLatest();
    return unsubscribe;
  }, [applyStoredMessages]);

  useEffect(() => {
    if (status === "ready" || status === "error") applyStoredMessages();
  }, [status, applyStoredMessages]);

  // Opening the chat jumps instantly to the very bottom so the newest message is right there.
  useEffect(() => {
    if (messagesRef.current.length === 0) return;
    const frame = window.requestAnimationFrame(() => {
      autoScrollLockedRef.current = false;
      requestPiScrollToBottom("instant");
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const resetStuckReply = useCallback(async () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    setHoldReply(false);
    setPreparing(false);
    // Abort any prior stream and wait until it truly settles, then reset every error flag.
    if (status === "submitted" || status === "streaming") {
      await stop().catch(() => {});
    }
    clearError();
  }, [status, stop, clearError]);

  // Tapping the edit pencil always works: stop any stuck reply, lock the bottom auto-scroll
  // and open the inline box in place (never jump to the bottom of the chat).
  const beginEdit = useCallback(
    (message: PiUIMessage) => {
      void resetStuckReply();
      releaseAutoScroll();
      autoScrollLockedRef.current = true;
      setEditing(message);
    },
    [resetStuckReply, releaseAutoScroll],
  );

  const cancelEdit = useCallback(() => setEditing(null), []);

  const saveEdit = useCallback(
    async (messageId: string, value: string) => {
      const currentMessages = messagesRef.current;
      const currentEditing = editingRef.current;
      const target =
        currentEditing?.id === messageId
          ? currentEditing
          : currentMessages.find((message) => message.id === messageId);
      if (!target) throw new Error("This message slipped away — take a breath, and try once more. 🤍");
      // Abort any prior stream fully and reset all error/retry flags before rebuilding history.
      await resetStuckReply();
      const next = editedConversation(currentMessages, messageId, value);
      if (target.role === "assistant") {
        await addMemories([makeMoment(nanoid(10), "Refined scene", value, ["Refined"], threadId, Date.now())]);
      }
      saveThreadMessages(threadId, next);
      dirty.current = true;
      setMessages(next);
      setEditing(null);
      releaseAutoScroll();
      if (target.role === "user") {
        clearError();
        localTurnRef.current = true;
        holdReplyForSacredPause();
        requestPiScrollToBottom();
        try {
          // History is rebuilt strictly up to the edited message; stream a fresh reply now.
          await regenerate({ messageId });
        } catch {
          clearError();
          toast.error("Your words are saved. Take one breath and tap Try again — I am right here. 🤍");
        }
      } else {
        toast.success("Reply and cherished scene saved on this device. Signed-in backup follows in the background.");
        requestPiScrollToBottom();
      }
    },
    [threadId, setMessages, regenerate, resetStuckReply, holdReplyForSacredPause, releaseAutoScroll, clearError],
  );

  const activeThread = threads.find((thread) => thread.id === threadId);
  const isArchived = Boolean(activeThread?.archived);
  const isSanctuary = isSanctuaryThread(threadId);
  const canArchiveCurrent = Boolean(activeThread) || messages.length > 0;
  const toggleCurrentArchive = useCallback(() => {
    if (busy || !canArchiveCurrent || isSanctuary) return;
    try {
      setThreadArchived(threadId, !isArchived);
      toast.success(isArchived ? "Chat restored to your chats 🤍" : "Chat archived safely — find it in Archived Chats 🤍");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't archive this chat.");
    }
  }, [busy, canArchiveCurrent, isArchived, isSanctuary, threadId]);

  const startNewThread = useCallback(() => {
    if (busy) return;
    setChatsOpen(false);
    // A fresh thread id gives a clean chat. Old threads stay saved and keep their own ids.
    void navigate({ to: "/chat/$threadId", params: { threadId: `thread-${nanoid(10)}` } });
  }, [busy, navigate]);

  // Turns a fresh golden page inside the same Eternal Thread: every old message above the
  // divider stays saved and scrollable, while /api/chat starts fresh from the new page down.
  const turnFreshPage = useCallback(() => {
    if (busy) return;
    const current = messagesRef.current;
    if (current.length === 0) return;
    const last = current[current.length - 1];
    if (last && isFreshPageDivider(last)) return;
    if (status === "error") clearError();
    // Inside Abhiraj's Sacred Sanctuary, Fresh Page safely archives the old snapshot into
    // Archive and opens a brand-new, spotless sanctuary page.
    if (isSanctuaryThread(threadId)) {
      startFreshSanctuaryPage();
      dirty.current = false;
      releaseAutoScroll();
      setMessages([]);
      toast.success("Golden page safely archived. A fresh sanctuary page is ready. 🪷");
      return;
    }
    const divider: PiUIMessage = {
      id: `${FRESH_PAGE_ID_PREFIX}${nanoid(10)}`,
      role: "system",
      parts: [{ type: "text", text: FRESH_PAGE_LABEL }],
    };
    const next = [...current, divider];
    dirty.current = true;
    saveThreadMessages(threadId, next);
    setMessages(next);
    releaseAutoScroll();
    requestPiScrollToBottom();
  }, [busy, status, clearError, threadId, setMessages, releaseAutoScroll]);

  return (
    <div
      className="pi-sanctuary dark parchment-wash flex h-dvh flex-col"
      style={{ "--pi-text-size": `${settings.textSize}px` } as CSSProperties}
    >
      <SanctuaryBackdrop />

      <header
        className="relative z-30 flex flex-wrap items-center gap-2 px-4"
        style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}
      >
        <button
          type="button"
          onClick={startNewThread}
          disabled={busy}
          aria-label="+ New Chat"
          title="Start a new chat — all old chats stay safe"
          className="flex min-h-11 items-center gap-2 rounded-full border border-[rgba(255,215,0,0.5)] bg-[rgba(255,215,0,0.16)] px-5 text-sm font-semibold tracking-wide text-[#FFE9A8] shadow-soft transition-colors hover:border-[rgba(255,215,0,0.8)] hover:bg-[rgba(255,215,0,0.26)] active:bg-[rgba(255,215,0,0.32)] disabled:opacity-50"
        >
          <Plus className="size-4" /> New Chat
        </button>
        <button
          type="button"
          onClick={() => setChatsOpen(true)}
          aria-label="Open chat history"
          title="Your chat history"
          className="flex min-h-11 items-center gap-1.5 rounded-full border border-[rgba(255,215,0,0.22)] bg-[rgba(7,11,24,0.5)] px-4 text-xs font-medium tracking-wide text-[#FFF0C8] shadow-soft transition-colors hover:border-[rgba(255,215,0,0.45)] hover:text-[#FFE9A8]"
        >
          <History className="size-4" /> Chats
        </button>
        <button
          type="button"
          onClick={toggleCurrentArchive}
          disabled={busy || !canArchiveCurrent || isSanctuary}
          aria-label={isArchived ? "Unarchive this chat" : "Archive this chat"}
          aria-pressed={isArchived}
          title={isSanctuary ? "Abhiraj's Sacred Sanctuary is permanent — it can never be archived" : isArchived ? "Bring this chat back from Archived Chats — nothing is ever deleted" : "Archive this chat — saved forever, never deleted"}
          className={cn(
            "flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-xs font-medium tracking-wide text-[#FFE9A8] shadow-soft transition-colors active:bg-[rgba(255,215,0,0.3)] disabled:opacity-50",
            isArchived
              ? "border-[rgba(255,215,0,0.85)] bg-[rgba(255,215,0,0.32)] hover:bg-[rgba(255,215,0,0.4)]"
              : "border-[rgba(255,215,0,0.4)] bg-[rgba(255,215,0,0.12)] hover:border-[rgba(255,215,0,0.7)] hover:bg-[rgba(255,215,0,0.22)]",
          )}
        >
          <Archive className="size-4" /> Archive
        </button>
        <button
          type="button"
          onClick={turnFreshPage}
          disabled={busy || messages.length === 0}
          aria-label="Turn a Fresh Golden Page"
          title="Turn a fresh golden page — old messages stay safe above the divider"
          className="flex min-h-11 items-center gap-1.5 rounded-full border border-[rgba(255,215,0,0.3)] bg-[rgba(255,215,0,0.1)] px-4 text-xs font-medium tracking-wide text-[#FFE9A8] shadow-soft transition-colors hover:border-[rgba(255,215,0,0.55)] hover:bg-[rgba(255,215,0,0.18)] active:bg-[rgba(255,215,0,0.24)] disabled:opacity-50"
        >
          <Sparkles className="size-4" /> Fresh Page
        </button>
      </header>

      <button
        type="button"
        onClick={openSettings}
        aria-label="Settings"
        title="Settings"
        className="pi-settings-orb"
      >
        <Settings className="size-4" />
      </button>

      <Conversation
        className="min-h-0 flex-1"
        initial={messages.length === 0 ? false : "instant"}
        targetScrollTop={holdStreamScroll}
      >
        <ScrollToBottomOnSignal />
        <ConversationContent
          scrollClassName="pi-scroll-surface"
          className="mx-auto min-h-full w-full max-w-[720px] gap-8 px-5 pb-10 pt-6 sm:gap-10 sm:px-8 sm:pt-8"
          style={{ paddingBottom: `${keyboardOffset + 145}px` }}
        >
          {messages.length === 0 && !busy ? (
            <Welcome onPick={sendStarter} />
          ) : (
            displayMessages.map((message, index) => {
              // Non-destructive golden chapter divider: old messages stay above, untouched.
              if (isFreshPageDivider(message)) {
                return (
                  <div
                    key={message.id}
                    role="separator"
                    aria-label="New golden chapter begins"
                    data-pi-fresh-page="true"
                    className="flex flex-col items-center gap-2 py-1 text-center animate-rise"
                  >
                    <span aria-hidden="true" className="h-px w-full max-w-xs bg-gradient-to-r from-transparent via-[rgba(255,215,0,0.55)] to-transparent" />
                    <span className="rounded-full border border-[rgba(255,215,0,0.35)] bg-[rgba(255,215,0,0.08)] px-4 py-1.5 text-xs font-medium tracking-wide text-[#FFE9A8]">
                      {FRESH_PAGE_LABEL}
                    </span>
                    <span aria-hidden="true" className="h-px w-full max-w-xs bg-gradient-to-r from-transparent via-[rgba(255,215,0,0.55)] to-transparent" />
                  </div>
                );
              }
              // Hide the fresh reply during the sacred 4 second writing pause.
              if (holdReply && message.role === "assistant" && index > lastUserIndex) return null;
              return (
              <Fragment key={message.id}>
                <MessageView
                  message={message}
                  streaming={status === "streaming" && index === displayMessages.length - 1}
                  canRegenerate={index === messages.length - 1 && message.role === "assistant"}
                  unfold={message.role === "assistant" && index > lastUserIndex}
                  onRegenerate={handleRegenerate}
                  onEdit={beginEdit}
                  editing={editing?.id === message.id}
                  onEditSave={saveEdit}
                  onEditCancel={cancelEdit}
                  onBookmark={setBookmark}
                  busy={busy}
                  editInputRef={editInputRef}
                />
                {showTyping && index === lastUserIndex && message.role === "user" && (
                  <TypingIndicator leaving={!waitingForPi} />
                )}
              </Fragment>
              );
            })
          )}

          {status === "error" && error && (
            <div className="flex flex-col items-start gap-2 rounded-2xl border border-destructive/30 bg-pi-card px-4 py-3 text-sm text-foreground shadow-soft animate-rise">
              <p>
                {error.message && !isRawHtmlReply(error.message) ? error.message : "Pi couldn't reply just now."}
              </p>
              <Button size="sm" variant="soft" className="rounded-full" onClick={handleRegenerate}>
                <RotateCcw /> Try again
              </Button>
            </div>
          )}
        </ConversationContent>
        <ConversationScrollButton className="bottom-3 bg-pi-card shadow-soft" />
      </Conversation>

      <ChatComposer
        ref={composerRef}
        threadId={threadId}
        keyboardOffset={keyboardOffset}
        busy={busy}
        status={status}
        onSend={send}
        onStop={stop}
      />

      <ChatsDrawer
        open={chatsOpen}
        onOpenChange={setChatsOpen}
        activeId={threadId}
        onNewChat={startNewThread}
        onOpenSettings={openSettings}
      />
      <SettingsDrawer
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        onOpenChats={() => {
          setSettingsOpen(false);
          setChatsOpen(true);
        }}
        onLiveCall={() => {
          setSettingsOpen(false);
          setCallOpen(true);
        }}
        onContinueScene={(thread, scene) => {
          saveDraft(thread, scene);
          if (thread === threadId) {
            composerRef.current?.setText(scene);
          } else void navigate({ to: '/chat/$threadId', params: { threadId: thread } });
        }}
      />
      <LiveCall open={callOpen} onOpenChange={setCallOpen} busy={busy} reply={lastReply ? messageText(lastReply) : ""} replyId={lastReply?.id ?? ""} chatError={status === "error"} onSend={spoken => void send({ text: spoken, files: [] })} onStop={stop} />
      <BookmarkMoment message={bookmark} threadId={threadId} onClose={() => setBookmark(null)} />
      <ReminderClock />
    </div>
  );
}
