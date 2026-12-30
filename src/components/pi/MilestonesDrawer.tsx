import { nanoid } from "nanoid";
import { Milestone, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { makeMilestone, milestoneBody, MILESTONE_PREFIX } from "@/lib/pi/moments";
import { addMemories, removeMemory, useMemories } from "@/lib/pi/storage";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  threadId: string;
};

/** Calm, golden-accented drawer that keeps Abhiraj's milestones and breakthroughs close. */
export function MilestonesDrawer({ open, onOpenChange, threadId }: Props) {
  const memories = useMemories();
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const milestones = useMemo(
    () => memories.filter((memory) => memory.name.startsWith(MILESTONE_PREFIX)),
    [memories],
  );

  const saveMilestone = async () => {
    const cleanTitle = title.trim();
    const cleanNote = note.trim();
    if (!cleanTitle && !cleanNote) return;
    setSaving(true);
    try {
      await addMemories([
        makeMilestone(
          nanoid(10),
          cleanTitle || cleanNote.slice(0, 60),
          cleanNote || cleanTitle,
          threadId,
          Date.now(),
        ),
      ]);
      setTitle("");
      setNote("");
      toast.success("Milestone saved in your sanctuary. ✨");
    } catch {
      toast.error("Could not save your milestone. Please retry.");
    } finally {
      setSaving(false);
    }
  };

  const removeMilestone = async (id: string) => {
    try {
      await removeMemory(id);
      toast.success("Milestone removed. 🤍");
    } catch {
      toast.error("Could not remove that milestone. Please retry.");
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="pi-sheet-surface flex w-[94%] max-w-md flex-col gap-0 bg-background p-0">
        <SheetHeader className="border-b border-sanctuary-gold/30 px-5 pb-4 pt-6 text-left">
          <SheetTitle className="flex items-center gap-2 font-serif text-xl">
            <span aria-hidden="true">✨</span>
            <Milestone className="size-5 text-sanctuary-gold" />
            Milestones
          </SheetTitle>
          <SheetDescription>
            Save your favourite replies, self-belief breakthroughs and personal milestones here.
          </SheetDescription>
        </SheetHeader>

        <div className="pi-scroll-surface flex-1 space-y-4 overflow-y-auto px-4 py-4">
          <section className="space-y-3 rounded-2xl border border-sanctuary-gold/35 bg-gradient-to-br from-sanctuary-gold/15 to-sanctuary-gold/5 p-4 shadow-soft">
            <h3 className="font-serif text-base font-semibold text-foreground">Save a new milestone</h3>
            <Input
              aria-label="Milestone title"
              placeholder="A title, like “I believed in my Osaka dream”"
              value={title}
              maxLength={120}
              onChange={(event) => setTitle(event.target.value)}
            />
            <textarea
              aria-label="Milestone note"
              placeholder="Write the moment, reply or breakthrough you want to keep…"
              value={note}
              maxLength={4000}
              onChange={(event) => setNote(event.target.value)}
              className="min-h-24 w-full resize-y rounded-xl border border-input bg-background px-3 py-2 font-serif text-sm leading-relaxed text-foreground outline-none focus-visible:ring-2 focus-visible:ring-sanctuary-gold"
            />
            <Button
              type="button"
              variant="soft"
              className="w-full rounded-full border border-sanctuary-gold/45 bg-sanctuary-gold/15 font-serif text-foreground hover:bg-sanctuary-gold/25"
              disabled={saving || (!title.trim() && !note.trim())}
              onClick={() => void saveMilestone()}
            >
              {saving ? "Saving…" : "✨ Save milestone"}
            </Button>
          </section>

          {milestones.length === 0 ? (
            <p className="px-1 font-serif text-sm italic text-muted-foreground">
              Your milestones will bloom here. Tap the bookmark on any reply and choose “Save as Milestone”,
              or write one above. 🪷
            </p>
          ) : (
            <ol className="space-y-3 border-l border-sanctuary-gold/40 pl-4">
              {milestones.map((memory) => (
                <li
                  key={memory.id}
                  className="space-y-2 rounded-2xl border border-sanctuary-gold/25 bg-pi-card p-4 shadow-soft"
                >
                  <time className="text-xs text-muted-foreground">
                    {new Date(memory.addedAt).toLocaleDateString()}
                  </time>
                  <h4 className="font-serif font-semibold text-foreground">
                    {memory.name.slice(MILESTONE_PREFIX.length)}
                  </h4>
                  <p className="max-h-48 overflow-y-auto whitespace-pre-wrap font-serif text-sm leading-relaxed text-foreground/90">
                    {milestoneBody(memory)}
                  </p>
                  <Button
                    type="button"
                    variant="quiet"
                    size="sm"
                    className="rounded-full"
                    aria-label={`Remove ${memory.name}`}
                    onClick={() => void removeMilestone(memory.id)}
                  >
                    <Trash2 className="size-3.5" /> Remove
                  </Button>
                </li>
              ))}
            </ol>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
