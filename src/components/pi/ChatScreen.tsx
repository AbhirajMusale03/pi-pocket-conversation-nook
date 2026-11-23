import { useChat } from "@ai-sdk/react";
import { useNavigate } from "@tanstack/react-router";
import { DefaultChatTransport } from "ai";
import { nanoid } from "nanoid";
import { Globe, Plus, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Conversation, ConversationContent, ConversationScrollButton } from "@/components/ai-elements/conversation";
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
import { Shimmer } from "@/components/ai-elements/shimmer";
import { Button } from "@/components/ui/button";
import { documentsToMemories, MAX_FILE_BYTES, processFiles } from "@/lib/pi/attachments";
import { trimForRequest } from "@/lib/pi/convert";
import { wantsSearch } from "@/lib/pi/search";
import {
  addMemories,
  getMemories,
  getSettings,
  loadMessages,
  saveThreadMessages,
  updateSettings,
  useSettings,
} from "@/lib/pi/storage";
import type { PiUIMessage } from "@/lib/pi/types";

import { AttachmentsPreview } from "./AttachmentsPreview";
import { ChatsDrawer } from "./ChatsDrawer";
import { MessageView } from "./MessageView";
import { PiHeader } from "./PiHeader";
import { SettingsDrawer } from "./SettingsDrawer";
import { Welcome } from "./Welcome";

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

function SubmitButton({ text, status, onStop }: { text: string; status: ReturnType<typeof useChat>["status"]; onStop: () => void }) {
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

export default function ChatScreen({ threadId }: { threadId: string }) {
  const navigate = useNavigate();
  const settings = useSettings();
  const [initialMessages] = useState(() => loadMessages(threadId));
  const [chatsOpen, setChatsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [text, setText] = useState("");
  const [preparing, setPreparing] = useState(false);
  const [searchOn, setSearchOn] = useState(false);
  const [searching, setSearching] = useState(false);
  const searchNext = useRef(false);
  const dirty = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const transport = useMemo(
    () =>
      new DefaultChatTransport<PiUIMessage>({
        api: "/api/chat",
        prepareSendMessagesRequest: ({ id, messages }) => {
          const current = getSettings();
          return {
            body: {
              id,
              messages: trimForRequest(messages),
              mode: current.mode,
              memories: getMemories().map((m) => ({ name: m.name, text: m.text })),
              ...(current.apiKey ? { apiKey: current.apiKey } : {}),
              search: searchNext.current,
            },
          };
        },
      }),
    [],
  );

  const { messages, sendMessage, status, stop, error, regenerate } = useChat<PiUIMessage>({
    id: threadId,
    messages: initialMessages,
    transport,
  });

  // Save this chat whenever a turn settles (or a message is sent).
  useEffect(() => {
    if (!dirty.current || status === "streaming" || messages.length === 0) return;
    try {
      saveThreadMessages(threadId, messages);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save this chat.");
    }
  }, [messages, status, threadId]);

  // Keep the message box ready for typing.
  useEffect(() => {
    if (status === "ready" || status === "error") textareaRef.current?.focus({ preventScroll: true });
  }, [status, threadId]);

  const newChat = () => navigate({ to: "/chat/$threadId", params: { threadId: nanoid(10) } });

  const send = async ({ text: raw, files }: PromptInputMessage) => {
    const message = raw.trim();
    if (!message && files.length === 0) return;
    setPreparing(true);
    try {
      const { images, media, documents, errors } = await processFiles(files);
      errors.forEach((e) => toast.error(e));
      if (documents.length) {
        try {
          addMemories(documentsToMemories(documents, () => nanoid(10)));
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Couldn't save that memory file.");
        }
      }
      if (!message && images.length === 0 && media.length === 0 && documents.length === 0) return;
      dirty.current = true;
      searchNext.current = searchOn;
      setSearching(searchOn || wantsSearch(message));
      setSearchOn(false);
      setText("");
      void sendMessage({
        role: "user",
        parts: [
          ...images,
          ...media,
          ...documents.map((d) => ({ type: "data-attachment" as const, data: d })),
          ...(message ? [{ type: "text" as const, text: message }] : []),
        ],
      });
    } finally {
      setPreparing(false);
    }
  };

  const busy = status === "submitted" || status === "streaming" || preparing;
  const last = messages.at(-1);
  const waiting =
    preparing || status === "submitted" || (status === "streaming" && last?.role === "user");
  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  const sharedMedia = lastUser?.parts.find((p) => p.type === "file" && !p.mediaType.startsWith("image/"));
  const waitingLabel = preparing
    ? "Pi is getting it ready…"
    : searching
      ? "Pi is searching the web for you…"
      : sharedMedia && sharedMedia.type === "file"
      ? sharedMedia.mediaType.startsWith("video/")
        ? "Pi is watching…"
        : "Pi is listening…"
      : settings.mode === "thinking"
        ? "Pi is reflecting deeply…"
        : "Pi is typing…";

  return (
    <div className="parchment-wash flex h-dvh flex-col">
      <PiHeader
        mode={settings.mode}
        onModeChange={(mode) => updateSettings({ mode })}
        theme={settings.theme}
        onThemeChange={(theme) => updateSettings({ theme })}
        onOpenChats={() => setChatsOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onNewChat={newChat}
      />

      <Conversation className="flex-1">
        <ConversationContent className="mx-auto min-h-full w-full max-w-2xl gap-5 px-4 py-5">
          {messages.length === 0 && !waiting ? (
            <Welcome onPick={(s) => void send({ text: s, files: [] })} />
          ) : (
            messages.map((m, i) => (
              <MessageView
                key={m.id}
                message={m}
                streaming={status === "streaming" && i === messages.length - 1}
              />
            ))
          )}

          {waiting && (
            <div className="flex items-center gap-2 pl-1 animate-rise">
              <span className="online-glow size-2 rounded-full bg-online" />
              <Shimmer className="font-serif text-[0.95rem] italic">
                {waitingLabel}
              </Shimmer>
            </div>
          )}

          {status === "error" && error && (
            <div className="flex flex-col items-start gap-2 rounded-2xl border border-destructive/30 bg-pi-card px-4 py-3 text-sm text-foreground shadow-soft animate-rise">
              <p>{error.message || "Pi couldn't reply just now."}</p>
              <Button
                size="sm"
                variant="soft"
                className="rounded-full"
                onClick={() => {
                  dirty.current = true;
                  void regenerate();
                }}
              >
                <RotateCcw /> Try again
              </Button>
            </div>
          )}
        </ConversationContent>
        <ConversationScrollButton className="bottom-3 bg-pi-card shadow-soft" />
      </Conversation>

      <div className="safe-bottom border-t border-border/60 bg-background/90 px-3 pt-2.5 backdrop-blur-md">
        <div className="mx-auto w-full max-w-2xl">
          <PromptInput
            onSubmit={send}
            multiple
            globalDrop
            maxFileSize={MAX_FILE_BYTES}
            onError={(e) => toast.error(e.message)}
            className="[&_[data-slot=input-group]]:rounded-3xl [&_[data-slot=input-group]]:border-border [&_[data-slot=input-group]]:bg-pi-card [&_[data-slot=input-group]]:shadow-card"
          >
            <AttachmentsPreview />
            <PromptInputTextarea
              ref={textareaRef}
              placeholder="Talk to Pi, or share a song or video link…"
              value={text}
              onChange={(e) => setText(e.currentTarget.value)}
              className="min-h-12 px-4 text-[0.95rem]"
            />
            <PromptInputFooter className="px-2 pb-2">
              <PromptInputTools>
                <AddAttachmentButton />
                <PromptInputButton
                  size="sm"
                  onClick={() => setSearchOn((v) => !v)}
                  aria-pressed={searchOn}
                  aria-label="Let Pi search the web for this message"
                  className={
                    searchOn
                      ? "rounded-full bg-primary px-3 text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground"
                      : "rounded-full bg-surface px-3 text-foreground hover:bg-accent"
                  }
                >
                  <Globe className="size-4" /> Search
                </PromptInputButton>
              </PromptInputTools>
              <SubmitButton text={text} status={busy && status === "ready" ? "submitted" : status} onStop={stop} />
            </PromptInputFooter>
          </PromptInput>
        </div>
      </div>

      <ChatsDrawer open={chatsOpen} onOpenChange={setChatsOpen} activeId={threadId} onNewChat={newChat} />
      <SettingsDrawer open={settingsOpen} onOpenChange={setSettingsOpen} />
    </div>
  );
}
