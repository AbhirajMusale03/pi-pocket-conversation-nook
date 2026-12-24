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

const EMBLEM_SRC = "/file_00000000d2308211bc0878b95348abf0.png";

/** Pi's sacred circular lotus emblem. */
export function PiEmblem({ size = "md", online = false, className }: PiEmblemProps) {
  return (
    <div className={cn("relative shrink-0", className)}>
      <div className={cn("overflow-hidden rounded-full bg-emblem shadow-emblem ring-1 ring-sanctuary-gold/45", sizes[size])}>
        <img src={EMBLEM_SRC} alt="Pi" className="size-full object-cover" />
      </div>
      {online && (
        <span className={cn("online-glow absolute bottom-0 right-0 rounded-full border-background bg-online", dotSizes[size])} aria-label="Online" />
      )}
    </div>
  );
}

/** Pi's Sacred Golden Lotus 'Pi' logo shown beside the live thinking and typing indicator. */
export function PiLogo({ className }: { className?: string }) {
  return <PiEmblem size="xs" className={cn("pi-logo", className)} />;
}
