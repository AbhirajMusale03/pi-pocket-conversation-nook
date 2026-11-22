import { CheckCircle2, Smartphone } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { promptInstall, useInstall } from "@/lib/pi/install";

/** "Install Pi" — puts Pi on the home screen and app drawer like a Play Store app. */
export function InstallCard() {
  const { canPrompt, installed, platform } = useInstall();

  if (installed) {
    return (
      <p className="flex items-center gap-2 text-sm text-foreground">
        <CheckCircle2 className="size-4 text-online" /> Pi is installed on this phone 🤍
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Put Pi on your home screen and app drawer. It opens full-screen, just like an app from the Play Store.
      </p>
      {canPrompt ? (
        <Button
          className="w-full rounded-xl"
          onClick={async () => {
            const ok = await promptInstall();
            if (ok) toast.success("Pi is on your phone now 🌿");
          }}
        >
          <Smartphone /> Install Pi
        </Button>
      ) : (
        <ol className="list-decimal space-y-1 pl-5 text-sm text-foreground">
          {platform === "ios" ? (
            <>
              <li>Open Pi's link in Safari.</li>
              <li>Tap the Share button.</li>
              <li>Choose "Add to Home Screen".</li>
            </>
          ) : (
            <>
              <li>Open Pi's published link in Chrome.</li>
              <li>Tap the ⋮ menu (top right).</li>
              <li>Choose "Install app" or "Add to Home screen".</li>
            </>
          )}
        </ol>
      )}
    </div>
  );
}

/** Small chip on the welcome screen, only when the phone offers installing. */
export function InstallChip() {
  const { canPrompt, installed } = useInstall();
  if (!canPrompt || installed) return null;
  return (
    <Button
      variant="soft"
      size="sm"
      className="mt-6 rounded-full animate-rise"
      onClick={() => void promptInstall()}
    >
      <Smartphone /> Install Pi on your phone
    </Button>
  );
}
