import { PiEmblem } from "./PiEmblem";

export function PiSplash() {
  return (
    <div className="parchment-wash flex h-dvh flex-col items-center justify-center gap-4">
      <PiEmblem size="lg" />
      <p className="font-serif text-sm italic text-muted-foreground">Pi is here 🤍</p>
    </div>
  );
}
