import { Link } from "@tanstack/react-router";
import { formatDistanceToNow } from "date-fns";
import {
  Archive,
  ArchiveRestore,
  BookOpen,
  CheckCircle2,
  Cloud,
  Download,
  MessageCircleHeart,
  Moon,
  Pin,
  Search,
  Settings2,
  Smartphone,
  SquarePen,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { useAccount } from "@/lib/pi/cloud-sync";
import { downloadBackup } from "@/lib/pi/download";
import { promptInstall, useInstall } from "@/lib/pi/install";
import { isSanctuaryThread, loadMessages, setThreadArchived, togglePin, updateSettings, useMemories, useSettings, useThreads } from "@/lib/pi/storage";
import type { Thread } from "@/lib/pi/types";
import { cn } from "@/lib/utils";

import { PiEmblem } from "./PiEmblem";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeId: string;
  onNewChat: () => void;
  onOpenSettings: () => void;
};

function searchText(thread: Thread): string {
  const messageText = loadMessages(thread.id).flatMap((message) =>
    message.parts.map((part) => {
      if (part.type === "text") return part.text;
      if (part.type === "data-attachment") return `${part.data.name} ${part.data.text}`;
      return "";
    }),
  ).join(" ");
  return `${thread.title} ${messageText}`.toLowerCase();
}

export function ChatsDrawer({ open, onOpenChange, activeId, onNewChat, onOpenSettings }: Props) {
  const threads = useThreads();
  const memories = useMemories();
  const settings = useSettings();
  const account = useAccount();
  const install = useInstall();
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<"chats" | "archived">("chats");

  const archivedCount = useMemo(() => threads.filter((thread) => thread.archived).length, [threads]);
  const chatCount = threads.length - archivedCount;
  const activeThread = threads.find((thread) => thread.id === activeId);
  const activeArchived = Boolean(activeThread?.archived);
  const activeSanctuary = isSanctuaryThread(activeId);
  const canArchiveActive = Boolean(activeThread) || loadMessages(activeId).length > 0;

  const visibleThreads = useMemo(() => {
    const term = query.trim().toLowerCase();
    return threads
      .filter((thread) => Boolean(thread.archived) === (tab === "archived"))
      .filter((thread) => !term || searchText(thread).includes(term))
      .slice()
      .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.updatedAt - a.updatedAt);
  }, [threads, query, tab]);

  const archiveActive = () => {
    if (!canArchiveActive || activeSanctuary) return;
    try {
      setThreadArchived(activeId, !activeArchived);
      toast.success(activeArchived ? "Chat restored to your chats 🤍" : "Chat archived safely — find it in Archived Chats 🤍");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't archive this chat.");
    }
  };

  const setArchived = (thread: Thread, archived: boolean) => {
    if (isSanctuaryThread(thread.id)) return;
    try {
      setThreadArchived(thread.id, archived);
      toast.success(archived ? "Chat archived safely — find it in Archived Chats 🤍" : "Chat restored to your chats 🤍");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't archive this chat.");
    }
  };

  const openSettings = () => {
    onOpenChange(false);
    onOpenSettings();
  };

  const installApp = async () => {
    if (install.canPrompt) {
      const ok = await promptInstall();
      if (ok) toast.success("Pi is on your phone now 🌿");
      return;
    }
    openSettings();
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="flex w-[86%] max-w-xs flex-col gap-0 bg-sidebar p-0 text-sidebar-foreground">
        <SheetHeader className="safe-top px-4 pb-3 pt-5 text-left">
          <div className="flex items-center gap-3">
            <PiEmblem size="sm" />
            <div className="min-w-0">
              <SheetTitle className="truncate font-serif text-lg">Pi, Your Personal Ai</SheetTitle>
              <SheetDescription className="truncate text-xs">Abhiraj's Private Companion 🤍</SheetDescription>
            </div>
          </div>
        </SheetHeader>

        <div className="space-y-2 px-3">
          <Button className="min-h-11 w-full justify-start rounded-xl" onClick={() => { onNewChat(); onOpenChange(false); }}>
            <SquarePen /> New Chat
          </Button>
          <Button
            variant="soft"
            aria-pressed={activeArchived}
            disabled={!canArchiveActive || activeSanctuary}
            title={activeSanctuary ? "Abhiraj's Sacred Sanctuary is permanent — it can never be archived" : undefined}
            onClick={archiveActive}
            className={cn(
              "min-h-11 w-full justify-start rounded-xl border px-3",
              activeArchived
                ? "border-sanctuary-gold/70 bg-sanctuary-gold/25 text-foreground hover:bg-sanctuary-gold/35"
                : "border-sanctuary-gold/45 bg-sanctuary-gold/12 text-foreground hover:bg-sanctuary-gold/22",
            )}
          >
            {activeArchived ? <ArchiveRestore /> : <Archive />}
            {activeSanctuary ? "Permanent sanctuary" : activeArchived ? "Unarchive this chat" : "Archive this chat"}
          </Button>
          <Button variant="soft" className="h-auto w-full justify-start rounded-xl px-3 py-2.5" onClick={openSettings}>
            <Cloud className="shrink-0 text-forest-soft" />
            <span className="min-w-0 flex-1 text-left">
              <span className="block truncate text-sm">{account.userId ? account.email || "Cloud backup on" : "Cloud Backup & Sync"}</span>
              <span className="block text-xs font-normal text-muted-foreground">
                {account.userId ? (account.syncing ? "Backing up now…" : "Private account connected") : "Optional · keep Pi across devices"}
              </span>
            </span>
          </Button>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search chats, dreams, characters…"
              aria-label="Search saved chats"
              className="rounded-xl bg-background pl-9"
            />
          </div>
        </div>

        <div className="mx-3 mb-1 mt-3 grid grid-cols-2 gap-1 rounded-xl bg-surface p-1" role="tablist" aria-label="Chat folders">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "chats"}
            onClick={() => setTab("chats")}
            className={cn(
              "rounded-lg px-2 py-1.5 text-xs font-medium transition-colors",
              tab === "chats" ? "bg-sanctuary-gold/20 text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
            )}
          >
            Chats {chatCount > 0 ? `(${chatCount})` : ""}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "archived"}
            onClick={() => setTab("archived")}
            className={cn(
              "rounded-lg px-2 py-1.5 text-xs font-medium transition-colors",
              tab === "archived" ? "bg-sanctuary-gold/20 text-foreground shadow-soft" : "text-muted-foreground hover:text-foreground",
            )}
          >
            Archived Chats {archivedCount > 0 ? `(${archivedCount})` : ""}
          </button>
        </div>
        <p className="px-5 pb-1 pt-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">
          {tab === "archived" ? "Archived Chats" : "Your chats"}
        </p>
        <nav className="min-h-24 flex-1 overflow-y-auto px-2 pb-2" aria-label={tab === "archived" ? "Archived chats" : "Saved chats"}>
          {visibleThreads.length === 0 ? (
            <p className="px-3 py-8 text-center font-serif text-sm italic text-muted-foreground">
              {query
                ? "No chats match that search."
                : tab === "archived"
                  ? "No archived chats yet. Tap Archive on any chat to keep it safe here 🤍"
                  : "No saved chats yet. Say hi to Pi 🌿"}
            </p>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {visibleThreads.map((thread) => (
                <li
                  key={thread.id}
                  className={cn("group flex items-center gap-0.5 rounded-xl pr-1 transition-colors", thread.id === activeId ? "bg-accent" : "hover:bg-surface")}
                >
                  <Link
                    to="/chat/$threadId"
                    params={{ threadId: thread.id }}
                    onClick={() => onOpenChange(false)}
                    className="flex min-w-0 flex-1 items-start gap-2.5 px-3 py-2.5"
                  >
                    <MessageCircleHeart className="mt-0.5 size-4 shrink-0 text-forest-soft" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-foreground">
                        {thread.pinned ? "📌 " : ""}{thread.title}
                      </span>
                      <span className="block text-xs text-muted-foreground">{formatDistanceToNow(thread.updatedAt, { addSuffix: true })}</span>
                    </span>
                  </Link>
                  <Button
                    variant="quiet"
                    size="icon-sm"
                    disabled={isSanctuaryThread(thread.id)}
                    aria-label={isSanctuaryThread(thread.id) ? `"${thread.title}" is permanent and cannot be archived` : thread.archived ? `Unarchive "${thread.title}"` : `Archive "${thread.title}"`}
                    aria-pressed={Boolean(thread.archived)}
                    title={isSanctuaryThread(thread.id) ? "Permanent sanctuary — it can never be archived" : thread.archived ? "Unarchive and resume anytime" : "Archive — always saved, never deleted"}
                    onClick={() => setArchived(thread, !thread.archived)}
                  >
                    {thread.archived ? (
                      <ArchiveRestore className="text-sanctuary-gold" />
                    ) : (
                      <Archive className="text-sanctuary-gold" />
                    )}
                  </Button>
                  <Button
                    variant="quiet"
                    size="icon-sm"
                    disabled={isSanctuaryThread(thread.id)}
                    aria-label={isSanctuaryThread(thread.id) ? `"${thread.title}" is pinned forever` : thread.pinned ? `Unpin "${thread.title}"` : `Pin "${thread.title}"`}
                    aria-pressed={thread.pinned}
                    title={isSanctuaryThread(thread.id) ? "Pinned forever" : thread.pinned ? "Unpin" : "Pin to top"}
                    onClick={() => togglePin(thread.id)}
                  >
                    <Pin className={thread.pinned || isSanctuaryThread(thread.id) ? "fill-current text-forest-soft" : ""} />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </nav>

        <section className="max-h-36 shrink-0 overflow-y-auto border-t border-sidebar-border px-3 py-2" aria-label="Memory Vault">
          <Button variant="quiet" className="h-9 w-full justify-start gap-2 px-1 text-xs font-medium uppercase tracking-wider" onClick={openSettings}>
            <BookOpen className="size-4 text-forest-soft" /> Memory Vault
            <span className="ml-auto rounded-full bg-surface px-2 py-0.5">{memories.length}</span>
          </Button>
          {memories.length === 0 ? (
            <p className="px-1 pb-1 text-xs text-muted-foreground">Your PDF, JSON and style references will appear here.</p>
          ) : (
            <ul className="space-y-1">
              {memories.slice(0, 3).map((memory) => (
                <li key={memory.id} className="truncate px-1 text-xs text-muted-foreground" title={memory.characters?.join(", ")}>
                  📄 {memory.name}{memory.characters?.length ? ` · ${memory.characters.slice(0, 3).join(", ")}` : ""}
                </li>
              ))}
              {memories.length > 3 && <li className="px-1 text-xs text-muted-foreground">+ {memories.length - 3} more in Settings</li>}
            </ul>
          )}
        </section>

        <div className="safe-bottom flex shrink-0 flex-col gap-0.5 border-t border-sidebar-border px-2 pt-2">
          {install.installed ? (
            <p className="flex items-center gap-3 px-3 py-2 text-sm text-foreground"><CheckCircle2 className="size-4 text-online" /> Pi is installed 🤍</p>
          ) : (
            <Button variant="quiet" className="h-10 justify-start gap-3 rounded-xl px-3" onClick={() => void installApp()}>
              <Smartphone className="text-forest-soft" /> Install App / APK
            </Button>
          )}
          <label className="flex h-10 cursor-pointer items-center gap-3 rounded-xl px-3 text-sm font-medium hover:bg-surface">
            <Moon className="size-4 text-forest-soft" />
            <span className="flex-1">Dark mode</span>
            <Switch checked={settings.theme === "dark"} onCheckedChange={(on) => updateSettings({ theme: on ? "dark" : "light" })} aria-label="Dark mode" />
          </label>
          <Button variant="quiet" className="h-10 justify-start gap-3 rounded-xl px-3" onClick={() => { downloadBackup(); toast.success("Memories exported as JSON 🤍"); }}>
            <Download className="text-forest-soft" /> Export memories (JSON)
          </Button>
          <Button variant="quiet" className="h-10 justify-start gap-3 rounded-xl px-3" onClick={openSettings}>
            <Settings2 className="text-forest-soft" /> Settings
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
