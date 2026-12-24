import { Eye, EyeOff, KeyRound } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { updateSettings, useSettings } from "@/lib/pi/storage";

const KEY_CHECK_URL = "https://openrouter.ai/api/v1/key";

async function checkKey(key: string): Promise<"ok" | "rejected" | "unknown"> {
  try {
    const response = await fetch(KEY_CHECK_URL, { headers: { Authorization: `Bearer ${key}` } });
    if (response.ok) return "ok";
    return response.status === 401 || response.status === 403 ? "rejected" : "unknown";
  } catch {
    return "unknown";
  }
}

export function OpenRouterKeyCard() {
  const settings = useSettings();
  const [draft, setDraft] = useState(settings.apiKey);
  const [visible, setVisible] = useState(false);
  const [checking, setChecking] = useState(false);
  const saved = settings.apiKey.trim();
  const changed = draft.trim() !== saved;

  const save = async () => {
    const key = draft.trim();
    updateSettings({ apiKey: key });
    if (!key) {
      toast("OpenRouter key removed from this device.");
      return;
    }
    setChecking(true);
    const result = await checkKey(key);
    setChecking(false);
    if (result === "rejected") toast.error("Saved, but OpenRouter did not accept this key. Please check it.");
    else if (result === "ok") toast.success("OpenRouter is connected. Pi will reply through the free models 🤍");
    else toast.success("Key saved on this device. Pi will use it for every reply 🤍");
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Paste your key from openrouter.ai/keys. It stays only on this phone and is never synced to the cloud.
      </p>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label htmlFor="openrouter-key" className="sr-only">
          OpenRouter API key
        </label>
        <div className="relative flex-1">
          <Input
            id="openrouter-key"
            type={visible ? "text" : "password"}
            autoComplete="off"
            spellCheck={false}
            placeholder="sk-or-v1-…"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            className="rounded-xl bg-background pr-10 font-mono text-sm"
          />
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? "Hide key" : "Show key"}
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
          >
            {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
        <Button type="submit" className="rounded-xl" disabled={checking || !changed}>
          {checking ? "Checking…" : "Save"}
        </Button>
      </form>
      <p className="flex items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
        <KeyRound className="size-3.5 text-forest-soft" />
        {saved ? "Key saved · gemma-3-27b-it:free, then llama-3.3-70b-instruct:free" : "No key saved yet · Pi uses the free key-less backup"}
      </p>
    </div>
  );
}
