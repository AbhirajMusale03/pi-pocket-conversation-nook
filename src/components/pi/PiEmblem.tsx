import { cn } from "@/lib/utils";

type PiEmblemProps = {
  size?: "xs" | "sm" | "md" | "lg";
  online?: boolean;
  className?: string;
};

const sizes = {
  xs: "size-8 text-sm",
  sm: "size-10 text-base",
  md: "size-12 text-lg",
  lg: "size-20 text-3xl",
};

const dotSizes = {
  xs: "size-2 border-2",
  sm: "size-2.5 border-2",
  md: "size-3 border-2",
  lg: "size-4 border-[3px]",
};

/** Pi's circular forest-green emblem with a living "online" dot. */
export function PiEmblem({ size = "md", online = true, className }: PiEmblemProps) {
  return (
    <div className={cn("relative shrink-0", className)}>
      <div
        className={cn(
          "flex items-center justify-center rounded-full bg-emblem font-serif font-semibold italic text-emblem-foreground shadow-emblem ring-1 ring-forest-soft/30",
          sizes[size],
        )}
        aria-label="Pi"
      >
        <span className="-mt-0.5 tracking-tight">Pi</span>
      </div>
      {online && (
        <span
          className={cn(
            "online-glow absolute bottom-0 right-0 rounded-full border-background bg-online",
            dotSizes[size],
          )}
          aria-label="Online"
        />
      )}
    </div>
  );
}
