import { Menu, Moon, SquarePen, Sun } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { Theme } from "@/lib/pi/storage";

import { PiEmblem } from "./PiEmblem";

type Props = {
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
  onOpenSidebar: () => void;
  onNewChat: () => void;
};

/** Slim top bar: menu (opens the sidebar), Pi's name, theme switch and new chat. */
export function PiHeader({ theme, onThemeChange, onOpenSidebar, onNewChat }: Props) {
  return (
    <header className="safe-top sticky top-0 z-20 bg-background/80 px-2 pb-2 backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-3xl items-center gap-1.5">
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
      </div>
    </header>
  );
}
