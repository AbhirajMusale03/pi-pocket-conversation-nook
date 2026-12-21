import { Menu, Moon, Phone, Settings, SquarePen, Sun } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { Theme } from "@/lib/pi/storage";

import { PiEmblem } from "./PiEmblem";
import { CalmAudio } from "./CalmAudio";

type Props = {
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
  onOpenSidebar: () => void;
  onNewChat: () => void;
  onLiveCall: () => void;
  onOpenSettings: () => void;
};

/** Slim top bar: menu (opens the sidebar), Pi's name, theme switch, new chat and settings. */
export function PiHeader({ theme, onThemeChange, onOpenSidebar, onNewChat, onLiveCall, onOpenSettings }: Props) {
  return (
    <header className="pi-sacred-header safe-top sticky top-0 z-20 px-2 pb-2 sm:px-4">
      <div className="mx-auto flex w-full max-w-[720px] flex-wrap items-center gap-1.5">
        <Button variant="quiet" size="icon" onClick={onOpenSidebar} aria-label="Open menu">
          <Menu />
        </Button>
        <PiEmblem size="xs" />
        <div className="min-w-0 flex-1 pl-1.5">
          <h1 className="truncate font-serif text-[1.02rem] font-semibold leading-tight text-foreground">
            Pi, Your Personal Ai
          </h1>
          <p className="truncate text-[0.7rem] text-muted-foreground">Abhiraj's Private Companion 🤍</p>
        </div>
        <Button
          variant="quiet"
          size="icon"
          onClick={() => onThemeChange(theme === "dark" ? "light" : "dark")}
          aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
        >
          {theme === "dark" ? <Sun /> : <Moon />}
        </Button>
        <Button variant="quiet" size="icon" onClick={onNewChat} aria-label="New chat">
          <SquarePen />
        </Button>
        <Button variant="quiet" size="icon" onClick={onOpenSettings} aria-label="Settings and Google cloud sync">
          <Settings />
        </Button>
      </div>
      <div className="mx-auto flex w-full max-w-[720px] items-center justify-between border-b border-sanctuary-gold/25 px-2">
        <span className="font-serif text-sm text-sanctuary-gold" aria-hidden="true">🪷</span>
        <div className="flex items-center gap-1">
          <CalmAudio />
          <Button variant="quiet" size="sm" onClick={onLiveCall} aria-label="Live Voice Call"><Phone className="size-4" /><span className="text-xs">Talk Live</span></Button>
        </div>
      </div>
    </header>
  );
}
