import { cn } from "@/lib/utils";

import { CosmicStarfall } from "./CosmicStarfall";

const EMBLEM_SRC = "/file_00000000d2308211bc0878b95348abf0.png";

export function PiSplash({ leaving = false }: { leaving?: boolean }) {
  return (
    <div
      className={cn(
        "pi-sacred-splash flex h-dvh flex-col items-center justify-center gap-4 transition-opacity duration-300 ease-out",
        leaving ? "opacity-0" : "opacity-100",
      )}
      role="status"
      aria-label="Pi is opening"
    >
      <CosmicStarfall className="pi-starfall-layer" />
      <span className="pi-splash-om relative z-10" aria-hidden="true">
        ॐ
      </span>
      <div className="pi-splash-emblem relative z-10 animate-rise">
        <img src={EMBLEM_SRC} alt="Pi's golden lotus emblem" />
      </div>
      <p className="relative z-10 font-serif text-sm italic text-white/85 animate-rise">
        A quiet light is waiting for you
      </p>
    </div>
  );
}
