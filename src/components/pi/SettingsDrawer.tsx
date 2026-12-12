import { nanoid } from "nanoid";
import {
  BookOpen,
  Brain,
  Cloud,
  Download,
  FileText,
  KeyRound,
  Moon,
  Palette,
  RefreshCw,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Upload,
} from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { documentsToMemories, processFiles } from "@/lib/pi/attachments";
import { deleteCloudItem, useAccount } from "@/lib/pi/cloud-sync";
import { downloadBackup } from "@/lib/pi/download";
import { downloadMemoriesPdf } from "@/lib/pi/export-pdf";
import { FREE_MODELS, OPTIONAL_MODELS } from "@/lib/pi/openrouter";
import { DEFAULT_INSTRUCTIONS } from "@/lib/pi/preferences";
import { prepareSacredPhoto } from '@/lib/pi/sacred-photo';
import {
  addMemories,
  clearAllData,
  importBackup,
  removeMemory,
  updateSettings,
  useMemories,
  useSettings,
  saveSacredPhoto,
  useSacredPhoto,
} from "@/lib/pi/storage";
import { checkForAppUpdates } from "@/lib/pwa-register";
import { cn } from "@/lib/utils";

import { AccountCard } from "./AccountCard";
import { CustomInstructionsEditor } from "./CustomInstructionsEditor";
import { InstallCard } from "./InstallCard";
import { ReadingControls } from "./ReadingControls";
import { DailyReminders } from "./DailyReminders";
import { CherishedMoments } from "./CherishedMoments";
import { MOMENT_PREFIX } from "@/lib/pi/moments";

type Props = { open: boolean; onOpenChange: (open: boolean) => void; onContinueScene: (thread: string, text: string) => void };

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

export function SettingsDrawer({ open, onOpenChange, onContinueScene }: Props) {
  const settings = useSettings();
  const sacredPhoto = useSacredPhoto();
  const sacredRef = useRef<HTMLInputElement>(null);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const memories = useMemories();
  const account = useAccount();
  const [keyDraft, setKeyDraft] = useState("");
  const [savingFiles, setSavingFiles] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);
  const memoryRef = useRef<HTMLInputElement>(null);
  const styleRef = useRef<HTMLInputElement>(null);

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

  const doImport = async (file: File) => {
    try {
      const result = await importBackup(JSON.parse(await file.text()));
      toast.success(`Restored ${result.chats} chats and ${result.memories} memories.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't read that backup.");
    }
  };

  const addMemoryFiles = async (files: FileList, purpose: "memory" | "style") => {
    setSavingFiles(true);
    try {
      const parts = await Promise.all(
        [...files].map(async (file) => ({
          type: "file" as const,
          filename: file.name,
          mediaType: file.type,
          url: await fileToDataUrl(file),
        })),
      );
      const { documents, errors, images } = await processFiles(parts);
      if (images.length && purpose === "memory") errors.push("Photos belong in Custom Instructions as style references, or share them in chat.");
      errors.forEach((error) => toast.error(error));
      const now = Date.now();
      const imageMemories = purpose === "style"
        ? images.map((image) => ({
            id: nanoid(10),
            name: image.filename ?? "Style screenshot",
            kind: "text" as const,
            text: "This is Abhiraj's private visual style reference. Match its spacing, message rhythm, formatting and emotional cadence when the image is available; do not copy its words unless asked.",
            addedAt: now,
            characters: [],
            chunks: [],
            purpose: "style" as const,
            sourceUrl: image.url,
            sourceType: image.mediaType,
          }))
        : [];
      const items = [
        ...documentsToMemories(documents.map((document) => ({ ...document, purpose })), () => nanoid(10)),
        ...imageMemories,
      ];
      if (items.length) {
        await addMemories(items);
        toast.success(
          purpose === "style"
            ? "Your style reference is saved. Pi will use its formatting in future replies ✨"
            : `Safely saved ${items.length === 1 ? items[0]?.name : `${items.length} files`}. Pi can search every indexed section 🌿`,
        );
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save that file.");
    } finally {
      setSavingFiles(false);
    }
  };

  const forget = async (id: string, name: string) => {
    try {
      await removeMemory(id);
      await deleteCloudItem("memories", id);
      toast(`Removed ${name} from this device and your backup.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't remove that memory.");
    }
  };

  const exportPdf = async () => {
    setExportingPdf(true);
    try {
      await downloadMemoriesPdf();
      toast.success("Your PDF keepsake is ready 🤍");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't create the PDF.");
    } finally {
      setExportingPdf(false);
    }
  };

  const checkUpdates = async () => {
    setCheckingUpdate(true);
    try {
      toast(await checkForAppUpdates());
    } finally {
      setCheckingUpdate(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-[94%] max-w-md flex-col gap-0 bg-background p-0">
        <SheetHeader className="border-b border-border px-5 pb-4 pt-6 text-left">
          <SheetTitle className="font-serif text-xl">Settings</SheetTitle>
          <SheetDescription>
            {account.userId ? "Your private choices and cloud backup." : "Everything stays private on this phone unless you sign in."}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          <Section title="Cloud Backup & Sync" icon={<Cloud className="size-4" />}>
            <AccountCard />
          </Section>

          <Section title="Reading & Performance" icon={<BookOpen className="size-4" />}>
            <ReadingControls />
          </Section>
          <Section title="Daily Warm Reminders" icon={<Sparkles className="size-4" />}><DailyReminders /></Section>

          <Section title="Custom Instructions & Style Reference" icon={<Sparkles className="size-4" />}>
            <p className="mb-3 text-sm text-muted-foreground">
              Shape Pi's warmth, scene pacing and formatting. These instructions stay editable and follow truthful, safe replies.
            </p>
            <CustomInstructionsEditor key={account.userId ?? "local"} instructions={settings.instructions} defaultInstructions={DEFAULT_INSTRUCTIONS} />
            <input
              ref={styleRef}
              type="file"
              hidden
              multiple
              accept=".pdf,.json,.txt,.md,application/pdf,application/json,text/plain,text/markdown,image/*"
              onChange={(event) => {
                if (event.target.files?.length) void addMemoryFiles(event.target.files, "style");
                event.target.value = "";
              }}
            />
            <Button variant="soft" className="mt-3 w-full rounded-xl" disabled={savingFiles} onClick={() => styleRef.current?.click()}>
              <Upload /> {savingFiles ? "Reading every readable section…" : "Attach PDF / Photo Style Reference"}
            </Button>
            <p className="mt-2 text-xs text-muted-foreground">
              PDF text is indexed in full. Reference photos are sent privately to a vision-capable model when you chat.
            </p>
          </Section>

          <Section title="Appearance" icon={<Palette className="size-4" />}>
            <input ref={sacredRef} hidden type="file" accept="image/*" aria-label="Sacred photo" onChange={async event => {
              const file = event.target.files?.[0]; event.target.value = '';
              if (!file) return;
              setSavingPhoto(true);
              try { saveSacredPhoto(await prepareSacredPhoto(file)); toast.success('Your sacred photo is saved on this device. 🪷'); }
              catch (error) { toast.error(error instanceof Error ? error.message : 'Could not save the photo.'); }
              finally { setSavingPhoto(false); }
            }} />
            <Button variant="soft" className="mb-3 w-full" disabled={savingPhoto} onClick={() => sacredRef.current?.click()}><Upload />{savingPhoto ? 'Saving photo…' : '🪷 Change Sacred Photo'}</Button>
            {sacredPhoto && <Button variant="quiet" className="mb-3 w-full" onClick={() => saveSacredPhoto('')}>Restore original Buddha photo</Button>}
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Theme">
              {(
                [
                  { value: "dark", label: "Dark", icon: <Moon /> },
                  { value: "light", label: "Light", icon: <Sun /> },
                ] as const
              ).map((theme) => (
                <Button
                  key={theme.value}
                  role="radio"
                  aria-checked={settings.theme === theme.value}
                  variant={settings.theme === theme.value ? "default" : "outline"}
                  className={cn("rounded-xl")}
                  onClick={() => updateSettings({ theme: theme.value })}
                >
                  {theme.icon} {theme.label}
                </Button>
              ))}
            </div>
          </Section>

          <Section title="Conversation Model" icon={<Brain className="size-4" />}>
            <p className="mb-3 text-sm text-muted-foreground">
              Automatic tries your free models in order. Paid choices work when your OpenRouter account has credits.
            </p>
            <Select value={settings.model || "automatic"} onValueChange={(model) => updateSettings({ model: model === "automatic" ? "" : model })}>
              <SelectTrigger aria-label="Preferred conversation model" className="rounded-xl bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="automatic">Pi's automatic free-model blend</SelectItem>
                {FREE_MODELS.filter((model) => model !== "openrouter/free").map((model) => (
                  <SelectItem key={model} value={model}>{model.split("/")[1] ?? model}</SelectItem>
                ))}
                {OPTIONAL_MODELS.map((model) => (
                  <SelectItem key={model} value={model}>{model.split("/")[1] ?? model} · paid</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Section>

          <Section title="Install Pi on your phone" icon={<Smartphone className="size-4" />}>
            <InstallCard />
            <Button variant="outline" className="mt-3 w-full rounded-xl" disabled={checkingUpdate} onClick={() => void checkUpdates()}>
              <RefreshCw className={checkingUpdate ? "animate-spin" : ""} /> Check for App Updates
            </Button>
          </Section>

          <Section title="Memory Vault" icon={<Brain className="size-4" />}>
            <h4 className="mb-3 font-serif font-semibold">✨ Cherished Moments & Storyboard</h4>
            <CherishedMoments onClose={() => onOpenChange(false)} onContinue={onContinueScene} />
            <p className="mb-3 text-sm text-muted-foreground">
              Every readable section is indexed on this device. Pi receives the passages that match your question, not a false claim that a model read thousands of pages at once.
            </p>
            {memories.length === 0 ? (
              <p className="mb-3 font-serif text-sm italic text-muted-foreground">No memory files yet.</p>
            ) : (
              <ul className="mb-3 flex flex-col gap-1.5">
                {memories.filter(memory => !memory.name.startsWith(MOMENT_PREFIX)).map((memory) => (
                  <li key={memory.id} className="flex items-start gap-2 rounded-xl bg-surface px-3 py-2">
                    <FileText className="mt-0.5 size-4 shrink-0 text-forest-soft" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-foreground">{memory.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {memory.purpose === "style" ? "Style reference · " : ""}
                        {memory.pages ? `${memory.pages.toLocaleString()} pages · ` : ""}
                        {memory.text.length.toLocaleString()} characters
                      </span>
                      {!!memory.characters?.length && (
                        <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                          {memory.characters.slice(0, 12).join(", ")}
                        </span>
                      )}
                    </span>
                    <Button variant="quiet" size="icon-sm" aria-label={`Forget ${memory.name}`} onClick={() => void forget(memory.id, memory.name)}>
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
              onChange={(event) => {
                if (event.target.files?.length) void addMemoryFiles(event.target.files, "memory");
                event.target.value = "";
              }}
            />
            <Button variant="soft" className="w-full rounded-xl" disabled={savingFiles} onClick={() => memoryRef.current?.click()}>
              <Upload /> Add Reference / Memory File (.PDF / .JSON)
            </Button>
          </Section>

          <Section title="Full Backup" icon={<Download className="size-4" />}>
            <p className="mb-3 text-sm text-muted-foreground">Save chats, custom instructions and memories as JSON or a readable PDF.</p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" className="rounded-xl" onClick={() => { downloadBackup(); toast.success("JSON backup downloaded 🤍"); }}>
                <Download /> Export JSON
              </Button>
              <Button variant="outline" className="rounded-xl" disabled={exportingPdf} onClick={() => void exportPdf()}>
                <FileText /> {exportingPdf ? "Creating…" : "Export PDF"}
              </Button>
            </div>
            <Button variant="quiet" className="mt-2 w-full rounded-xl" onClick={() => importRef.current?.click()}>
              <Upload /> Restore JSON backup
            </Button>
            <input
              ref={importRef}
              type="file"
              hidden
              accept=".json,application/json"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void doImport(file);
                event.target.value = "";
              }}
            />
          </Section>

          <Section title="OpenRouter key" icon={<KeyRound className="size-4" />}>
            <p className="mb-3 text-sm text-muted-foreground">
              {settings.apiKey ? `Using your key ending in …${settings.apiKey.slice(-4)}.` : "Using the built-in key. Paste a new one to replace it on this phone."}
            </p>
            <div className="flex gap-2">
              <Input
                type="password"
                autoComplete="off"
                placeholder="sk-or-v1-…"
                value={keyDraft}
                onChange={(event) => setKeyDraft(event.target.value)}
                className="rounded-xl bg-background"
              />
              <Button className="rounded-xl" onClick={saveKey} disabled={!keyDraft.trim()}>Save</Button>
            </div>
            {settings.apiKey && (
              <Button variant="link" className="mt-1 h-auto px-0 text-xs" onClick={() => { updateSettings({ apiKey: "" }); toast("Back to the built-in key."); }}>
                Use the built-in key again
              </Button>
            )}
          </Section>

          <Button
            variant="quiet"
            className="w-full rounded-xl text-destructive hover:text-destructive"
            onClick={() => {
              if (!window.confirm("Erase chats, memories and settings from this device only? Your signed-in cloud backup is not erased.")) return;
              clearAllData();
              toast("Everything on this device was erased.");
            }}
          >
            <Trash2 /> Erase local data
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
