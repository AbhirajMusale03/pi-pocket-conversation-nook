import { useChat } from "@ai-sdk/react";
import { useNavigate } from "@tanstack/react-router";
import { DefaultChatTransport } from "ai";
import { nanoid } from "nanoid";
import { Palette, Plus, RotateCcw, Settings } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { toast } from "sonner";

import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import {
  PromptInput,
  PromptInputButton,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  usePromptInputAttachments,
  type PromptInputMessage,
} from "@/components/ai-elements/prompt-input";
import { Button } from "@/components/ui/button";
import { documentsToMemories, MAX_FILE_BYTES, processFiles, toPreview } from "@/lib/pi/attachments";
import { latestUserText, trimForRequest } from "@/lib/pi/convert";
import type { LiveLocation } from "@/lib/pi/awareness";
import { memoryContext } from "@/lib/pi/memory-client";
import { stripRawHtml } from "@/lib/pi/search";
import {
  addMemories,
  getMemories,
  getSettings,
  loadDraft,
  loadMessages,
  saveDraft,
  saveThreadMessages,
  updateSettings,
  useSettings,
} from "@/lib/pi/storage";
import type { PiUIMessage } from "@/lib/pi/types";
import { cn } from "@/lib/utils";

import { AttachmentsPreview } from "./AttachmentsPreview";
import { ChatsDrawer } from "./ChatsDrawer";
import { CosmicStarfall } from "./CosmicStarfall";
import { MessageView } from "./MessageView";
import { PiMindCard } from "./PiMindCard";
import { SanctuaryBackdrop } from './SanctuaryBackdrop';
import { SettingsDrawer } from "./SettingsDrawer";
import { VoiceInput } from "./VoiceInput";
import { Welcome } from "./Welcome";
import { CreativeStudio } from "./CreativeStudio";
import { LiveCall } from "./LiveCall";
import { MessageEditor } from "./MessageEditor";
import { BookmarkMoment } from "./BookmarkMoment";
import { ReminderClock } from "./DailyReminders";
import { editedConversation, makeMoment, messageText } from "@/lib/pi/moments";

const PILL_ON =
  "bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground";
const PILL_OFF = "bg-surface text-foreground hover:bg-accent";

function AddAttachmentButton() {
  const { openFileDialog } = usePromptInputAttachments();
  return (
    <PromptInputButton
      size="icon-sm"
      onClick={openFileDialog}
      aria-label="Attach photos, audio, videos, PDFs or notes"
      className="rounded-full bg-surface text-foreground hover:bg-accent"
    >
      <Plus className="size-4" />
    </PromptInputButton>
  );
}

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
      className="rounded-full"
    />
  );
}

async function imageDataUrl(url: string): Promise<string> {
  if (url.startsWith("data:")) return url;
  const blob = await fetch(url).then((response) => {
    if (!response.ok) throw new Error("Style image unavailable");
    return response.blob();
  });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export default function ChatScreen({ threadId }: { threadId: string }) {
  const navigate = useNavigate();
  const settings = useSettings();
  const [initialMessages] = useState(() => loadMessages(threadId));
  const [chatsOpen, setChatsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [callOpen, setCallOpen] = useState(false);
  const [editing, setEditing] = useState<PiUIMessage | null>(null);
  const [bookmark, setBookmark] = useState<PiUIMessage | null>(null);
  const [text, setText] = useState(() => loadDraft(threadId));
  const [preparing, setPreparing] = useState(false);
  const [searchOn, setSearchOn] = useState(false);
  const [searching, setSearching] = useState(false);
  const searchNext = useRef(false);
  const dirty = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const locationRef = useRef<LiveLocation | null>(null);

  const transport = useMemo(
    () =>
      new DefaultChatTransport<PiUIMessage>({
        api: "/api/chat",
        prepareSendMessagesRequest: async ({ id, messages }) => {
          const current = getSettings();
          const wireMessages = trimForRequest(messages);
          const query = latestUserText(wireMessages);
          const saved = getMemories();
          const [relevantMemories, styleImages] = await Promise.all([
            memoryContext(saved, query),
            Promise.all(
              saved
                .filter(
                  (memory) =>
                    memory.purpose === "style" &&
                    memory.sourceType?.startsWith("image/") &&
                    memory.sourceUrl,
                )
                .slice(0, 2)
                .map((memory) => imageDataUrl(memory.sourceUrl ?? "").catch(() => "")),
            ).then((urls) => urls.filter(Boolean)),
          ]);
          return {
            body: {
              id,
              messages: wireMessages,
              mode: current.mode,
              memories: relevantMemories,
              instructions: current.instructions,
              model: current.model,
              styleImages,
              ...(current.apiKey ? { apiKey: current.apiKey } : {}),
              search: searchNext.current,
              ...(locationRef.current ? { location: locationRef.current } : {}),
            },
          };
        },
      }),
    [],
  );

  const { messages, sendMessage, status, stop, error, regenerate, setMessages } = useChat<PiUIMessage>({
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

  useEffect(() => {
    const timer = window.setTimeout(() => saveDraft(threadId, text), 250);
    return () => window.clearTimeout(timer);
  }, [text, threadId]);

  useEffect(() => {
    if (status === "ready" || status === "error") {
      setSearching(false);
      textareaRef.current?.focus({ preventScroll: true });
    }
  }, [status, threadId]);

  // Entering from the Welcome card lands straight in the Talk to Pi… box.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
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

  const newChat = () => navigate({ to: "/chat/$threadId", params: { threadId: nanoid(10) } });
  const handleRegenerate = useCallback(() => {
    dirty.current = true;
    void regenerate();
  }, [regenerate]);

  const enableSearchFor = useCallback(
    (messageId: string) => {
      setSearchOn(true);
      searchNext.current = true;
      if (messages.at(-1)?.id === messageId) {
        setSearching(true);
        toast.success("🌐 Google Search is on. Researching for you now…");
        handleRegenerate();
      } else {
        toast.success("🌐 Google Search is on. Ask again and Pi will research it for you.");
      }
    },
    [handleRegenerate, messages],
  );

  const send = async ({ text: raw, files }: PromptInputMessage) => {
    const message = raw.trim();
    if (!message && files.length === 0) return;
    setPreparing(true);
    try {
      const { images, media, documents, errors } = await processFiles(files);
      errors.forEach((error) => toast.error(error));
      if (documents.length) {
        await addMemories(documentsToMemories(documents, () => nanoid(10)));
        toast.success(
          "Your file is safely saved and every readable section is indexed. Pi will use the passages that fit your question 🌿",
        );
      }
      if (!message && images.length === 0 && media.length === 0 && documents.length === 0) return;
      dirty.current = true;
      searchNext.current = searchOn;
      setSearching(searchOn);
      setSearchOn(false);
      setText("");
      saveDraft(threadId, "");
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
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't prepare that message.");
    } finally {
      setPreparing(false);
    }
  };

  const thinking = settings.mode === "thinking";
  const busy = status === "submitted" || status === "streaming" || preparing;
  const lastReply = messages.findLast(message => message.role === "assistant");
  const saveEdit = async (value: string) => {
    if (!editing || busy) throw new Error("Wait until Pi finishes replying.");
    const next = editedConversation(messages, editing.id, value);
    if (editing.role === "user" && messages.length > next.length && !window.confirm("Replace all replies after this message with a fresh response?")) return;
    if (editing.role === "assistant") await addMemories([makeMoment(nanoid(10), "Refined scene", value, ["Refined"], threadId, Date.now())]);
    saveThreadMessages(threadId, next);
    dirty.current = true; setMessages(next);
    if (editing.role === "user") { searchNext.current = false; void regenerate({ messageId: editing.id }); }
    else toast.success("Reply and cherished scene saved on this device. Signed-in backup follows in the background.");
  };
  const last = messages.at(-1);
  const lastUser = [...messages].reverse().find((message) => message.role === "user");
  const sharedMedia = lastUser?.parts.find(
    (part) => part.type === "file" && !part.mediaType.startsWith("image/"),
  );
  const mediaKind =
    sharedMedia && sharedMedia.type === "file"
      ? sharedMedia.mediaType.startsWith("video/")
        ? "video" as const
        : sharedMedia.mediaType.startsWith("audio/")
          ? "audio" as const
          : null
      : null;
  // Keep Pi's Mind & Research visible from the moment of sending until the first real word of the reply shows.
  const pendingAssistant = last?.role === "assistant" ? last : null;
  const pendingText = pendingAssistant ? stripRawHtml(messageText(pendingAssistant)).trim() : "";
  const replyStarted = status === "streaming" && Boolean(pendingAssistant) && pendingText.length > 0;
  const showThinking = busy && !replyStarted;
  const hasSources = pendingAssistant?.parts.some((part) => part.type === "data-sources") ?? false;
  const hasSearchHint = pendingAssistant?.parts.some((part) => part.type === "data-searchHint") ?? false;

  return (
    <div
      className={cn("pi-sanctuary dark parchment-wash flex h-dvh flex-col", settings.performance && "pi-performance")}
      style={{ "--pi-text-size": `${settings.textSize}px` } as CSSProperties}
    >
      <SanctuaryBackdrop />
      <CosmicStarfall className="pi-starfall-behind" />

      <Conversation className="min-h-0 flex-1">
        <ConversationContent
          scrollClassName="pi-scroll-surface"
          className="mx-auto min-h-full w-full max-w-[720px] gap-8 px-5 pb-10 pt-6 sm:gap-10 sm:px-8 sm:pt-8"
        >
          {messages.length === 0 && !showThinking ? (
            <Welcome onPick={(starter) => void send({ text: starter, files: [] })} />
          ) : (
            messages.map((message, index) => (
              <MessageView
                key={message.id}
                message={message}
                streaming={status === "streaming" && index === messages.length - 1}
                canRegenerate={index === messages.length - 1 && message.role === "assistant"}
                onRegenerate={handleRegenerate}
                onEdit={setEditing}
                onBookmark={setBookmark}
                onEnableSearch={enableSearchFor}
                searchOn={searchOn}
                busy={busy}
              />
            ))
          )}

          {showThinking && (
            <PiMindCard
              searchOn={searching || searchOn}
              hasSources={hasSources}
              hasSearchHint={hasSearchHint}
              preparing={preparing}
              media={mediaKind}
            />
          )}

          {status === "error" && error && (
            <div className="flex flex-col items-start gap-2 rounded-2xl border border-destructive/30 bg-pi-card px-4 py-3 text-sm text-foreground shadow-soft animate-rise">
              <p>{error.message || "Pi couldn't reply just now."}</p>
              <Button size="sm" variant="soft" className="rounded-full" onClick={handleRegenerate}>
                <RotateCcw /> Try again
              </Button>
            </div>
          )}
        </ConversationContent>
        <ConversationScrollButton className="bottom-3 bg-pi-card shadow-soft" />
      </Conversation>

      <div className="pi-sacred-composer safe-bottom px-3 pt-2 sm:px-6">
        <div className="mx-auto flex w-full max-w-[720px] items-end gap-2">
          <PromptInput
            onSubmit={send}
            multiple
            globalDrop
            maxFileSize={MAX_FILE_BYTES}
            onError={(error) => toast.error(error.message)}
            className="min-w-0 flex-1 [&_[data-slot=input-group]]:rounded-3xl [&_[data-slot=input-group]]:border-border/60 [&_[data-slot=input-group]]:bg-background [&_[data-slot=input-group]]:shadow-none"
          >
            <AttachmentsPreview />
            <PromptInputTextarea
              ref={textareaRef}
              placeholder="Talk to Pi…"
              value={text}
              onChange={(event) => setText(event.currentTarget.value)}
              className="min-h-12 px-4 text-[0.95rem]"
            />
            <PromptInputFooter className="px-2 pb-2">
              <PromptInputTools className="gap-1 sm:gap-2">
                <AddAttachmentButton />
                <PromptInputButton size="icon-sm" tooltip="Image & Video Studio" aria-label="Image & Video Studio" onClick={() => setStudioOpen(true)}><Palette className="size-4" /></PromptInputButton>
                <PromptInputButton
                  size="sm"
                  onClick={() => updateSettings({ mode: thinking ? "normal" : "thinking" })}
                  aria-pressed={thinking}
                  aria-label={
                    thinking
                      ? "DeepThink is on, tap for Normal mode"
                      : "Normal mode, tap for DeepThink"
                  }
                  className={cn("rounded-full px-3", thinking ? PILL_ON : PILL_OFF)}
                >
                  {thinking ? "🧠 DeepThink" : "🌿 Normal"}
                </PromptInputButton>
                <PromptInputButton
                  size="sm"
                  onClick={() => setSearchOn((value) => !value)}
                  aria-pressed={searchOn}
                  aria-label={
                    searchOn
                      ? "Google Search is on, tap to turn it off"
                      : "Google Search is off, tap to search the web for this message"
                  }
                  tooltip="🌐 Google Search — live web results for this message"
                  className={cn("rounded-full px-3", searchOn ? PILL_ON : PILL_OFF)}
                >
                  🌐 Google Search
                </PromptInputButton>
                <VoiceInput
                  disabled={busy}
                  onText={(spoken) =>
                    setText((current) => `${current}${current.trim() ? " " : ""}${spoken}`)
                  }
                />
              </PromptInputTools>
              <SubmitButton
                text={text}
                status={busy && status === "ready" ? "submitted" : status}
                onStop={stop}
              />
            </PromptInputFooter>
          </PromptInput>
          <Button
            variant="quiet"
            size="icon"
            onClick={() => setSettingsOpen(true)}
            aria-label="Settings"
            title="Settings"
            className="mb-0.5 shrink-0 rounded-full border border-sanctuary-gold/30 bg-background/80 text-muted-foreground shadow-soft backdrop-blur hover:bg-accent hover:text-foreground"
          >
            <Settings className="size-4" />
          </Button>
        </div>
      </div>

      <ChatsDrawer
        open={chatsOpen}
        onOpenChange={setChatsOpen}
        activeId={threadId}
        onNewChat={newChat}
        onOpenSettings={() => setSettingsOpen(true)}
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
          if (thread === threadId) { setText(scene); textareaRef.current?.focus({ preventScroll: true }); }
          else void navigate({ to: '/chat/$threadId', params: { threadId: thread } });
        }}
      />
      <CreativeStudio open={studioOpen} onOpenChange={setStudioOpen} />
      <LiveCall open={callOpen} onOpenChange={setCallOpen} busy={busy} reply={lastReply ? messageText(lastReply) : ""} replyId={lastReply?.id ?? ""} chatError={status === "error"} onSend={spoken => void send({ text: spoken, files: [] })} onStop={stop} />
      <MessageEditor message={editing} onClose={() => setEditing(null)} onSave={saveEdit} />
      <BookmarkMoment message={bookmark} threadId={threadId} onClose={() => setBookmark(null)} />
      <ReminderClock />
    </div>
  );
}
