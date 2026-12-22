import { cn } from "@/lib/utils";

import { CosmicStarfall } from "./CosmicStarfall";

export function PiSplash({ leaving = false }: { leaving?: boolean }) {
  return (
    <div
      className={cn(
        "pi-sacred-splash dark flex h-dvh flex-col items-center justify-end gap-4 transition-opacity duration-300 ease-out",
        leaving ? "opacity-0" : "opacity-100",
      )}
      role="status"
      aria-label="Pi is opening"
    >
      <CosmicStarfall className="pi-starfall-layer" />
      <p className="pi-splash-tagline relative z-10 px-6 text-center font-serif text-base italic text-[#fdf4dd] animate-rise">
        A quiet light is waiting for you
      </p>
    </div>
  );
}
