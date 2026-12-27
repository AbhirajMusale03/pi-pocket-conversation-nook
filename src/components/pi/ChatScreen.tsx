import { useChat } from "@ai-sdk/react";
import { useNavigate } from "@tanstack/react-router";
import { DefaultChatTransport } from "ai";
import { nanoid } from "nanoid";
import { Paperclip, RotateCcw, Settings } from "lucide-react";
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
import { HISTORY_LIMIT, latestUserText, stripFailedTurns, trimForRequest, type WireMessage } from "@/lib/pi/convert";
import type { LiveLocation } from "@/lib/pi/awareness";
import { memoryContext } from "@/lib/pi/memory-client";
import { cleanReplyText, stripRawHtml } from "@/lib/pi/search";
import {
  addMemories,
  getMemories,
  getSettings,
  loadDraft,
  loadMessages,
  saveDraft,
  saveThreadMessages,
  upgradeStoredInstructions,
  useSettings,
} from "@/lib/pi/storage";
import type { PiUIMessage } from "@/lib/pi/types";
import { cn } from "@/lib/utils";

import { AttachmentsPreview } from "./AttachmentsPreview";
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

/** Everything the 📎 button accepts: screenshots/photos (image/*) and readable files. */
const CHAT_ATTACH_ACCEPT =
  "image/*,audio/*,video/*,.pdf,.txt,.md,.markdown,.json,application/pdf,application/json,text/plain,text/markdown";

/** One-tap attach button in the composer bar (📎): screenshots, photos and files. */
function AttachButton() {
  const { files, openFileDialog } = usePromptInputAttachments();
  return (
    <PromptInputButton
      type="button"
      aria-label="Attach screenshot, photo or file"
      title="Attach screenshot, photo or file"
      tooltip="Attach screenshot, photo or file"
      onClick={openFileDialog}
      className="relative shrink-0 rounded-full text-foreground/80 hover:text-foreground"
    >
      <Paperclip className="size-4" />
      {files.length > 0 && (
        <span className="pointer-events-none absolute -right-0.5 -top-0.5 grid size-3.5 place-items-center rounded-full bg-sanctuary-gold text-[0.55rem] font-bold text-[#1B1503]">
          {files.length}
        </span>
      )}
    </PromptInputButton>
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
            <g className="pi-book-lines" stroke="#7A5512" strokeWidth="1" strokeLinecap="round" opacity="0.55">
              <path d="M12 20 C18 17.5 24 17.5 29 20" className="pi-book-line pi-book-line-1" />
              <path d="M12 25 C18 22.5 24 22.5 29 25" className="pi-book-line pi-book-line-2" />
              <path d="M12 30 C18 27.5 24 27.5 29 30" className="pi-book-line pi-book-line-3" />
              <path d="M43 20 C48 17.5 54 17.5 60 20" className="pi-book-line pi-book-line-2" />
              <path d="M43 25 C48 22.5 54 22.5 60 25" className="pi-book-line pi-book-line-3" />
              <path d="M43 30 C48 27.5 54 27.5 60 30" className="pi-book-line pi-book-line-1" />
            </g>
          </g>
          <g className="pi-book-dust">
            <circle cx="15" cy="14" r="1.1" className="pi-book-spark pi-book-spark-1" fill="#FFF3C4" />
            <circle cx="55" cy="12" r="0.9" className="pi-book-spark pi-book-spark-2" fill="#FFD700" />
            <circle cx="46" cy="42" r="1" className="pi-book-spark pi-book-spark-3" fill="#FFE9A8" />
            <circle cx="24" cy="44" r="0.8" className="pi-book-spark pi-book-spark-2" fill="#FFD700" />
          </g>
          <g className="pi-book-pen">
            <path
              d="M44 8 C47 13 46 19 40 24 L35 28 L33.5 25 L38 21.5 C42 16.5 42.5 12 44 8 Z"
              fill="url(#pi-book-ink)"
              stroke="#FFD700"
              strokeWidth="0.9"
              strokeLinejoin="round"
            />
            <path d="M33.5 25 L35 28 L32 27.5 Z" fill="#9A6B16" />
            <circle className="pi-book-ripple" cx="33" cy="28" r="2.4" stroke="#FFE9A8" strokeWidth="0.8" />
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

/** Sends the whole thread compactly (full history so Pi can build its #1-to-now timeline), merges consecutive same-role turns, and caps each message. */
function compactWireMessages(messages: WireMessage[], limit: number): WireMessage[] {
  const recent = stripFailedTurns(messages).slice(-limit);
  const merged: WireMessage[] = [];
  recent.forEach((message, index) => {
    const fromEnd = recent.length - 1 - index;
    const isLatest = fromEnd === 0;
    // The newest 10 messages keep detail; older ones stay tiny for the server's timeline.
    const cap = isLatest ? 1200 : fromEnd < 10 ? 180 : message.role === "user" ? 120 : 60;
    const parts = message.parts.map((part) => {
      if (part.type === "text" && typeof part["text"] === "string") {
        const text = part["text"].length > cap ? `${part["text"].slice(0, cap)}…` : part["text"];
        return { ...part, text };
      }
      // Media data is large; keep the request tiny so HTTP 413 never happens.
      return { type: "text", text: "[shared media omitted to keep the request small]" };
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
          const serverError = typeof json["error"] === "string" ? json["error"].trim() : "";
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
  const [initialMessages] = useState(() => loadMessages(threadId));
  const [settingsOpen, setSettingsOpen] = useState(false);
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
  const openedReplyIdRef = useRef<string | null>(null);
  const releaseAutoScroll = useCallback(() => {
    if (openingFrameRef.current !== null) {
      window.cancelAnimationFrame(openingFrameRef.current);
      openingFrameRef.current = null;
    }
    autoScrollLockedRef.current = false;
    openedReplyIdRef.current = null;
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
          const wireMessages = compactWireMessages(trimForRequest(messages), HISTORY_LIMIT);
          const query = latestUserText(wireMessages);
          const saved = getMemories();
          const relevantMemories = await memoryContext(saved, query);
          // Images are not sent: the whole request must stay under 3.5 KB (no HTTP 413).
          const styleImages: string[] = [];
          const memoryImages: string[] = [];
          return {
            body: {
              id,
              messages: wireMessages,
              mode: "thinking",
              stream: false,
              singlePacket: true,
              responseType: "json",
              memories: relevantMemories.slice(0, 2).map((memory) => ({
                name: String(memory.name ?? "").slice(0, 80),
                text: String(memory.text ?? "").slice(0, 120),
              })),
              instructions: String(current.instructions ?? "").slice(0, 180),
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

  // Quiet live location: use GPS only when the browser already allows it. Otherwise the
  // server uses Vercel city headers, IP geolocation or the Rajgurunagar/Pune default.
  useEffect(() => {
    let cancelled = false;
    const saveGps = (latitude: number, longitude: number) => {
      if (!cancelled) locationRef.current = { latitude, longitude, source: "gps" };
    };
    const readGps = () => {
      navigator.geolocation.getCurrentPosition(
        (position) => saveGps(position.coords.latitude, position.coords.longitude),
        () => {},
        { enableHighAccuracy: false, timeout: 6000, maximumAge: 10 * 60 * 1000 },
      );
    };
    if (!("geolocation" in navigator)) return;
    const permissions = navigator.permissions;
    if (!permissions?.query) return;
    permissions
      .query({ name: "geolocation" as PermissionName })
      .then((result) => {
        if (cancelled) return;
        if (result.state === "granted") readGps();
        else result.onchange = () => { if (!cancelled && result.state === "granted") readGps(); };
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
      const message = raw.trim();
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
        dirty.current = true;
        releaseAutoScroll();
        requestPiScrollToBottom();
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

  // Sacred Golden Grantha reading: glide Pi's reply into view only until the opening ten lines
  // (~240px) are clearly visible, using one smooth eased requestAnimationFrame motion with no
  // sudden jumps. As soon as those opening lines sit in view, every auto-scroll stops and the
  // view holds perfectly still for the rest of the message and after streaming finishes
  // (onFinish / done). The lock releases only when Abhiraj sends, edits or regenerates.
  const replyStreaming = status === "streaming" && !holdReply;
  const streamingReplyId = lastMessage?.id ?? null;
  const hasVisibleReplyText = smoothedStreamText.length > 0;
  useEffect(() => {
    if (!replyStreaming || !hasVisibleReplyText || !streamingReplyId) return;
    if (openedReplyIdRef.current === streamingReplyId) return;
    openedReplyIdRef.current = streamingReplyId;
    // Our eased glide owns the scroll position from here on; stick-to-bottom holds still.
    autoScrollLockedRef.current = true;
    let cancelled = false;
    const OPENING_REPLY_PX = 240;
    const OPENING_MARGIN_PX = 24;
    const GLIDE_MS = 620;
    const findSurface = () => {
      const scrollElement = document.querySelector<HTMLElement>(".pi-scroll-surface");
      const replies = scrollElement?.querySelectorAll<HTMLElement>('[data-pi-role="assistant"]');
      const reply = replies?.[replies.length - 1];
      return scrollElement && reply ? { scrollElement, reply } : null;
    };
    const followOpening = () => {
      if (cancelled) return;
      const found = findSurface();
      if (!found || found.reply.getBoundingClientRect().height < OPENING_REPLY_PX) {
        openingFrameRef.current = window.requestAnimationFrame(followOpening);
        return;
      }
      const { scrollElement, reply } = found;
      const surfaceRect = scrollElement.getBoundingClientRect();
      const replyRect = reply.getBoundingClientRect();
      const replyTop = replyRect.top - surfaceRect.top + scrollElement.scrollTop;
      const sliceBottom = replyTop + OPENING_REPLY_PX + OPENING_MARGIN_PX;
      const maxScroll = Math.max(0, scrollElement.scrollHeight - scrollElement.clientHeight);
      const desired = Math.min(maxScroll, sliceBottom - scrollElement.clientHeight);
      // Glide gently downward only if the opening ten lines are not fully in view yet.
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
        const element = document.querySelector<HTMLElement>(".pi-scroll-surface");
        if (!element) {
          openingFrameRef.current = null;
          return;
        }
        const progress = Math.min(1, (now - startedAt) / GLIDE_MS);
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
    openingFrameRef.current = window.requestAnimationFrame(followOpening);
    return () => {
      cancelled = true;
      if (openingFrameRef.current !== null) {
        window.cancelAnimationFrame(openingFrameRef.current);
        openingFrameRef.current = null;
      }
    };
  }, [replyStreaming, hasVisibleReplyText, streamingReplyId]);
  // Short replies that finish before 240px, or a stopped reply, hold still at once when done.
  useEffect(() => {
    if (replyStreaming || !openedReplyIdRef.current) return;
    if (openingFrameRef.current !== null) {
      window.cancelAnimationFrame(openingFrameRef.current);
      openingFrameRef.current = null;
    }
    autoScrollLockedRef.current = true;
  }, [replyStreaming]);
  const holdStreamScroll = useCallback(
    (target: number, { scrollElement }: { scrollElement: HTMLElement; contentElement: HTMLElement }) =>
      autoScrollLockedRef.current ? scrollElement.scrollTop : target,
    [],
  );

  const messagesRef = useRef(messages);
  messagesRef.current = messages;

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

  return (
    <div
      className="pi-sanctuary dark parchment-wash flex h-dvh flex-col"
      style={{ "--pi-text-size": `${settings.textSize}px` } as CSSProperties}
    >
      <SanctuaryBackdrop />

      <button
        type="button"
        onClick={openSettings}
        aria-label="Settings"
        title="Settings"
        className="pi-settings-orb"
      >
        <Settings className="size-4" />
      </button>

      <Conversation className="min-h-0 flex-1" targetScrollTop={holdStreamScroll}>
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

      <SettingsDrawer
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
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
