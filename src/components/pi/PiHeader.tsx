import { Menu, Moon, Settings2, SquarePen, Sun } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { Theme } from "@/lib/pi/storage";
import type { PiMode } from "@/lib/pi/types";
import { cn } from "@/lib/utils";

import { PiEmblem } from "./PiEmblem";

type Props = {
  mode: PiMode;
  onModeChange: (mode: PiMode) => void;
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
  onOpenChats: () => void;
  onOpenSettings: () => void;
  onNewChat: () => void;
};

const MODES: { value: PiMode; label: string }[] = [
  { value: "normal", label: "🌿 Normal" },
  { value: "thinking", label: "🧠 Thinking" },
];

export function PiHeader({ mode, onModeChange, theme, onThemeChange, onOpenChats, onOpenSettings, onNewChat }: Props) {
  return (
    <header className="safe-top sticky top-0 z-20 border-b border-border/70 bg-background/85 px-3 pb-2.5 backdrop-blur-md">
      <div className="flex items-center gap-2">
        <Button variant="quiet" size="icon" onClick={onOpenChats} aria-label="Your chats">
          <Menu />
        </Button>
        <PiEmblem size="sm" />
        <div className="min-w-0 flex-1 pl-1">
          <h1 className="truncate font-serif text-[1.05rem] font-semibold leading-tight text-foreground">
            Pi, Your Personal Ai
          </h1>
          <p className="truncate text-xs text-muted-foreground">Abhiraj's Private Companion 🤍</p>
        </div>
        <Button variant="quiet" size="icon" onClick={onNewChat} aria-label="New chat">
          <SquarePen />
        </Button>
        <Button variant="quiet" size="icon" onClick={onOpenSettings} aria-label="Settings">
          <Settings2 />
        </Button>
      </div>
      <div className="mt-2 grid grid-cols-[2.25rem_1fr_2.25rem] items-center">
        <span aria-hidden />
        <div className="flex justify-center">
        <div
          role="radiogroup"
          aria-label="Conversation mode"
          className="inline-flex rounded-full border border-border bg-surface p-1 shadow-soft"
        >
          {MODES.map((m) => (
            <button
              key={m.value}
              type="button"
              role="radio"
              aria-checked={mode === m.value}
              onClick={() => onModeChange(m.value)}
              className={cn(
                "rounded-full px-4 py-1.5 text-[0.8rem] font-medium transition-all duration-300",
                mode === m.value
                  ? "bg-primary text-primary-foreground shadow-soft"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
        </div>
        <Button
          variant="quiet"
          size="icon"
          onClick={() => onThemeChange(theme === "dark" ? "light" : "dark")}
          aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
        >
          {theme === "dark" ? <Sun /> : <Moon />}
        </Button>
      </div>
    </header>
  );
}
