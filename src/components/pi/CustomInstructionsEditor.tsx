import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { saveCustomInstructions } from "@/lib/pi/cloud-sync";

export function CustomInstructionsEditor({
  instructions,
  defaultInstructions,
}: {
  instructions: string;
  defaultInstructions: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmation, setConfirmation] = useState<"local" | "cloud" | null>(null);
  const [saveError, setSaveError] = useState("");
  const text = draft ?? instructions;
  const dirty = text !== instructions;

  const edit = (value: string) => {
    setDraft(value);
    setConfirmation(null);
    setSaveError("");
  };

  const save = async () => {
    setSaving(true);
    setConfirmation(null);
    setSaveError("");
    try {
      const destination = await saveCustomInstructions(text);
      setDraft(null);
      setConfirmation(destination);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Couldn't save your instructions. Please try again.";
      setSaveError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Textarea
        aria-label="Custom instructions"
        value={text}
        onChange={(event) => edit(event.target.value.slice(0, 20_000))}
        disabled={saving}
        className="min-h-48 rounded-xl bg-background leading-relaxed"
      />
      <Button
        variant={dirty || saveError ? "default" : "soft"}
        className="mt-3 w-full rounded-xl"
        disabled={saving}
        onClick={() => void save()}
      >
        {saving ? "Saving Custom Instructions…" : "💾 Save Custom Instructions"}
      </Button>
      <div className="mt-2" aria-live="polite" role="status">
        {dirty && <p className="text-xs font-medium text-forest-soft">Unsaved changes</p>}
        {confirmation && (
          <div className="rounded-lg bg-accent px-3 py-2 text-sm text-accent-foreground">
            <p className="font-medium">✅ Custom Instructions Saved!</p>
            <p className="mt-1 text-xs">
              {confirmation === "cloud"
                ? "Saved on this device and to your Cloud Account."
                : "Saved on this device. Sign in to also save to your Cloud Account."}
            </p>
          </div>
        )}
        {saveError && <p className="text-xs text-destructive">{saveError}</p>}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {text.length.toLocaleString()} / 20,000
        </span>
        <Button
          variant="link"
          className="h-auto px-0 text-xs"
          disabled={saving}
          onClick={() => edit(defaultInstructions)}
        >
          Restore warm default
        </Button>
      </div>
    </>
  );
}
