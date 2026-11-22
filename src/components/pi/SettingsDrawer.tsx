import { nanoid } from "nanoid";
import { Brain, Download, FileText, KeyRound, Moon, Smartphone, Sun, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { documentsToMemories, processFiles } from "@/lib/pi/attachments";
import {
  addMemories,
  clearAllData,
  exportBackup,
  importBackup,
  removeMemory,
  updateSettings,
  useMemories,
  useSettings,
} from "@/lib/pi/storage";
import { cn } from "@/lib/utils";

import { InstallCard } from "./InstallCard";

type Props = { open: boolean; onOpenChange: (open: boolean) => void };

function Section({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-pi-card p-4 shadow-soft">
      <h3 className="mb-3 flex items-center gap-2 font-serif text-base font-semibold text-foreground">
        <span className="text-forest-soft">{icon}</span>
        {title}
      </h3>
      {children}
    </section>
  );
}

async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function SettingsDrawer({ open, onOpenChange }: Props) {
  const settings = useSettings();
  const memories = useMemories();
  const [keyDraft, setKeyDraft] = useState("");
  const importRef = useRef<HTMLInputElement>(null);
  const memoryRef = useRef<HTMLInputElement>(null);

  const saveKey = () => {
    const value = keyDraft.trim();
    if (value && !value.startsWith("sk-or-")) {
      toast.error("That doesn't look like an OpenRouter key (it starts with sk-or-).");
      return;
    }
    updateSettings({ apiKey: value });
    setKeyDraft("");
    toast.success(value ? "Your new key is saved on this phone." : "Back to the built-in key.");
  };

  const doExport = () => {
    const blob = new Blob([JSON.stringify(exportBackup(), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pi-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Backup downloaded 🤍");
  };

  const doImport = async (file: File) => {
    try {
      const result = importBackup(JSON.parse(await file.text()));
      toast.success(`Restored ${result.chats} chats and ${result.memories} memories.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't read that backup.");
    }
  };

  const addMemoryFiles = async (files: FileList) => {
    const parts = await Promise.all(
      [...files].map(async (f) => ({
        type: "file" as const,
        filename: f.name,
        mediaType: f.type,
        url: await fileToDataUrl(f),
      })),
    );
    const { documents, errors, images } = await processFiles(parts);
    if (images.length) errors.push("Photos can be shared in chat, not saved as memories.");
    errors.forEach((e) => toast.error(e));
    if (documents.length) {
      try {
        addMemories(documentsToMemories(documents, () => nanoid(10)));
        toast.success(`Pi will remember ${documents.length === 1 ? documents[0]?.name : `${documents.length} files`} 🌿`);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Couldn't save that memory.");
      }
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-[92%] max-w-md flex-col gap-0 bg-background p-0">
        <SheetHeader className="border-b border-border px-5 pb-4 pt-6 text-left">
          <SheetTitle className="font-serif text-xl">Settings</SheetTitle>
          <SheetDescription>Everything here stays private on this phone.</SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          <Section title="Appearance" icon={<Moon className="size-4" />}>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Theme">
              {(
                [
                  { value: "dark", label: "Dark", icon: <Moon /> },
                  { value: "light", label: "Light", icon: <Sun /> },
                ] as const
              ).map((t) => (
                <Button
                  key={t.value}
                  role="radio"
                  aria-checked={settings.theme === t.value}
                  variant={settings.theme === t.value ? "default" : "outline"}
                  className={cn("rounded-xl")}
                  onClick={() => updateSettings({ theme: t.value })}
                >
                  {t.icon} {t.label}
                </Button>
              ))}
            </div>
          </Section>

          <Section title="Install Pi on your phone" icon={<Smartphone className="size-4" />}>
            <InstallCard />
          </Section>

          <Section title="Pi's memories" icon={<Brain className="size-4" />}>
            <p className="mb-3 text-sm text-muted-foreground">
              Documents you share (JSON, notes, PDFs) are remembered across every chat. Pi can also listen to
              audio, watch videos and open song or video links you send in chat.
            </p>
            {memories.length === 0 ? (
              <p className="mb-3 font-serif text-sm italic text-muted-foreground">No memory files yet.</p>
            ) : (
              <ul className="mb-3 flex flex-col gap-1.5">
                {memories.map((m) => (
                  <li key={m.id} className="flex items-center gap-2 rounded-xl bg-surface px-3 py-2">
                    <FileText className="size-4 shrink-0 text-forest-soft" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-foreground">{m.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {m.text.length.toLocaleString()} characters
                      </span>
                    </span>
                    <Button
                      variant="quiet"
                      size="icon-sm"
                      aria-label={`Forget ${m.name}`}
                      onClick={() => removeMemory(m.id)}
                    >
                      <Trash2 />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <input
              ref={memoryRef}
              type="file"
              multiple
              hidden
              accept=".json,.txt,.md,.markdown,.pdf,application/json,text/plain,text/markdown,application/pdf"
              onChange={(e) => {
                if (e.target.files?.length) void addMemoryFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <Button variant="soft" className="w-full rounded-xl" onClick={() => memoryRef.current?.click()}>
              <Upload /> Add memory file
            </Button>
          </Section>

          <Section title="Backup" icon={<Download className="size-4" />}>
            <p className="mb-3 text-sm text-muted-foreground">
              Save all chats and memories as one file, or restore from one.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" className="rounded-xl" onClick={doExport}>
                <Download /> Export
              </Button>
              <Button variant="outline" className="rounded-xl" onClick={() => importRef.current?.click()}>
                <Upload /> Restore
              </Button>
            </div>
            <input
              ref={importRef}
              type="file"
              hidden
              accept=".json,application/json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void doImport(f);
                e.target.value = "";
              }}
            />
          </Section>

          <Section title="OpenRouter key" icon={<KeyRound className="size-4" />}>
            <p className="mb-3 text-sm text-muted-foreground">
              {settings.apiKey
                ? `Using your key ending in …${settings.apiKey.slice(-4)}.`
                : "Using the built-in key. Paste a new one to replace it on this phone."}
            </p>
            <div className="flex gap-2">
              <Input
                type="password"
                autoComplete="off"
                placeholder="sk-or-v1-…"
                value={keyDraft}
                onChange={(e) => setKeyDraft(e.target.value)}
                className="rounded-xl bg-background"
              />
              <Button className="rounded-xl" onClick={saveKey} disabled={!keyDraft.trim()}>
                Save
              </Button>
            </div>
            {settings.apiKey && (
              <Button
                variant="link"
                className="mt-1 h-auto px-0 text-xs"
                onClick={() => {
                  updateSettings({ apiKey: "" });
                  toast("Back to the built-in key.");
                }}
              >
                Use the built-in key again
              </Button>
            )}
          </Section>

          <Button
            variant="quiet"
            className="w-full rounded-xl text-destructive hover:text-destructive"
            onClick={() => {
              if (!window.confirm("Erase every chat, memory and setting from this phone?")) return;
              clearAllData();
              toast("Everything was erased.");
            }}
          >
            <Trash2 /> Erase all data
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
