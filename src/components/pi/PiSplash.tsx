import { cn } from "@/lib/utils";

import { CosmicStarfall } from "./CosmicStarfall";
import { PiEmblem } from "./PiEmblem";

export function PiSplash({ leaving = false }: { leaving?: boolean }) {
  return (
    <div
      className={cn(
        "pi-sacred-splash dark flex h-dvh flex-col items-center justify-end gap-4 transition-opacity duration-200 ease-out",
        leaving ? "opacity-0" : "opacity-100",
      )}
      role="status"
      aria-label="Pi is opening"
    >
      <CosmicStarfall className="pi-starfall-layer" />
      <div className="relative z-10 flex w-full flex-1 items-start justify-center pt-[max(2.5rem,env(safe-area-inset-top))]">
        <PiEmblem size="lg" className="pi-splash-logo animate-rise" />
      </div>
      <p className="pi-splash-tagline relative z-10 px-6 text-center font-serif text-base italic text-[#fdf4dd] animate-rise">
        A quiet light is waiting for you
      </p>
    </div>
  );
}
