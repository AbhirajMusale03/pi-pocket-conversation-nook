import { Link } from "@tanstack/react-router";
import { formatDistanceToNow } from "date-fns";
import { MessageCircleHeart, SquarePen, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { deleteThread, useThreads } from "@/lib/pi/storage";
import { cn } from "@/lib/utils";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeId: string;
  onNewChat: () => void;
};

export function ChatsDrawer({ open, onOpenChange, activeId, onNewChat }: Props) {
  const threads = useThreads();

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="flex w-[86%] max-w-sm flex-col gap-0 bg-background p-0">
        <SheetHeader className="border-b border-border px-5 pb-4 pt-6 text-left">
          <SheetTitle className="font-serif text-xl">Your chats</SheetTitle>
          <SheetDescription>Every talk with Pi, saved on this phone.</SheetDescription>
        </SheetHeader>
        <div className="px-4 pt-4">
          <Button
            className="w-full justify-start rounded-xl"
            onClick={() => {
              onNewChat();
              onOpenChange(false);
            }}
          >
            <SquarePen /> New chat
          </Button>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-3" aria-label="Saved chats">
          {threads.length === 0 ? (
            <p className="px-3 py-8 text-center font-serif text-sm italic text-muted-foreground">
              No saved chats yet. Say hi to Pi 🌿
            </p>
          ) : (
            <ul className="flex flex-col gap-1">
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
      </SheetContent>
    </Sheet>
  );
}
