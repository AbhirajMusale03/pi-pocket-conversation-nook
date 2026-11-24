import { Link } from "@tanstack/react-router";
import { formatDistanceToNow } from "date-fns";
import { CheckCircle2, Download, KeyRound, MessageCircleHeart, Moon, Settings2, Smartphone, SquarePen, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { downloadBackup } from "@/lib/pi/download";
import { promptInstall, useInstall } from "@/lib/pi/install";
import { deleteThread, updateSettings, useSettings, useThreads } from "@/lib/pi/storage";
import { cn } from "@/lib/utils";

import { PiEmblem } from "./PiEmblem";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeId: string;
  onNewChat: () => void;
  onOpenSettings: () => void;
};

/** Left slide-out sidebar: new chat, saved chats and quick settings (DeepSeek / ChatGPT style). */
export function ChatsDrawer({ open, onOpenChange, activeId, onNewChat, onOpenSettings }: Props) {
  const threads = useThreads();
  const settings = useSettings();
  const install = useInstall();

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
      <SheetContent side="left" className="flex w-[84%] max-w-xs flex-col gap-0 bg-sidebar p-0 text-sidebar-foreground">
        <SheetHeader className="safe-top px-4 pb-3 pt-5 text-left">
          <div className="flex items-center gap-3">
            <PiEmblem size="sm" />
            <div className="min-w-0">
              <SheetTitle className="truncate font-serif text-lg">Pi, Your Personal Ai</SheetTitle>
              <SheetDescription className="truncate text-xs">Abhiraj's Private Companion 🤍</SheetDescription>
            </div>
          </div>
        </SheetHeader>

        <div className="px-3">
          <Button
            className="w-full justify-start rounded-xl"
            onClick={() => {
              onNewChat();
              onOpenChange(false);
            }}
          >
            <SquarePen /> New Chat
          </Button>
        </div>

        <p className="px-5 pb-1 pt-4 text-xs font-medium uppercase tracking-wider text-muted-foreground">Your chats</p>
        <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-2" aria-label="Saved chats">
          {threads.length === 0 ? (
            <p className="px-3 py-8 text-center font-serif text-sm italic text-muted-foreground">
              No saved chats yet. Say hi to Pi 🌿
            </p>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {threads.map((t) => (
                <li
                  key={t.id}
                  className={cn(
                    "group flex items-center gap-1 rounded-xl pr-1 transition-colors",
                    t.id === activeId ? "bg-accent" : "hover:bg-surface",
                  )}
                >
                  <Link
                    to="/chat/$threadId"
                    params={{ threadId: t.id }}
                    onClick={() => onOpenChange(false)}
                    className="flex min-w-0 flex-1 items-start gap-3 px-3 py-2.5"
                  >
                    <MessageCircleHeart className="mt-0.5 size-4 shrink-0 text-forest-soft" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-foreground">{t.title}</span>
                      <span className="block text-xs text-muted-foreground">
                        {formatDistanceToNow(t.updatedAt, { addSuffix: true })}
                      </span>
                    </span>
                  </Link>
                  <Button
                    variant="quiet"
                    size="icon-sm"
                    aria-label={`Delete "${t.title}"`}
                    onClick={() => {
                      if (!window.confirm("Delete this chat forever?")) return;
                      deleteThread(t.id);
                      toast("Chat deleted");
                      if (t.id === activeId) onNewChat();
                    }}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </nav>

        <div className="safe-bottom flex flex-col gap-0.5 border-t border-sidebar-border px-2 pt-2">
          {install.installed ? (
            <p className="flex items-center gap-3 px-3 py-2.5 text-sm text-foreground">
              <CheckCircle2 className="size-4 text-online" /> Pi is installed 🤍
            </p>
          ) : (
            <Button variant="quiet" className="h-11 justify-start gap-3 rounded-xl px-3" onClick={() => void installApp()}>
              <Smartphone className="text-forest-soft" /> Install App / APK
            </Button>
          )}
          <label className="flex h-11 cursor-pointer items-center gap-3 rounded-xl px-3 text-sm font-medium hover:bg-surface">
            <Moon className="size-4 text-forest-soft" />
            <span className="flex-1">Dark mode</span>
            <Switch
              checked={settings.theme === "dark"}
              onCheckedChange={(on) => updateSettings({ theme: on ? "dark" : "light" })}
              aria-label="Dark mode"
            />
          </label>
          <Button
            variant="quiet"
            className="h-11 justify-start gap-3 rounded-xl px-3"
            onClick={() => {
              downloadBackup();
              toast.success("Memories exported as JSON 🤍");
            }}
          >
            <Download className="text-forest-soft" /> Export memories (JSON)
          </Button>
          <Button variant="quiet" className="h-11 justify-start gap-3 rounded-xl px-3" onClick={openSettings}>
            <KeyRound className="text-forest-soft" /> API key
          </Button>
          <Button variant="quiet" className="h-11 justify-start gap-3 rounded-xl px-3" onClick={openSettings}>
            <Settings2 className="text-forest-soft" /> Settings
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
