import { cn } from "@/lib/utils";

const EMBLEM_SRC = "/file_00000000d2308211bc0878b95348abf0.png";

export function PiSplash({ leaving = false }: { leaving?: boolean }) {
  return (
    <div
      className={cn(
        "pi-sacred-splash flex h-dvh flex-col items-center justify-center gap-5 transition-opacity duration-600 ease-out",
        leaving ? "opacity-0" : "opacity-100",
      )}
      role="status"
      aria-label="Pi is opening"
    >
      <div className="pi-splash-emblem animate-rise">
        <img src={EMBLEM_SRC} alt="Pi's golden lotus emblem" />
      </div>
      <p className="font-serif text-sm italic text-white/85 animate-rise">A quiet light is waiting for you</p>
    </div>
  );
}
