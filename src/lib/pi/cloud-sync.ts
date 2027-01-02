import { useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";
import { safeEncodeURIComponent } from "./uri";
import type { Json } from "@/integrations/supabase/types";
import {
  addMemories,
  currentWorkspace,
  ETERNAL_THREAD_ID,
  exportBackup,
  getMemories,
  getSettings,
  getThreads,
  importBackup,
  loadMessages,
  subscribeLocal,
  switchWorkspace,
  touchThreadUpdatedAt,
  updateSettings,
} from "./storage";
import { migrateInstructions } from "./preferences";
import type { Memory, PiUIMessage, Thread } from "./types";

export type AccountState = {
  ready: boolean;
  userId: string | null;
  email: string;
  syncing: boolean;
  error: string;
  lastSync: number;
};
let state: AccountState = {
  ready: false,
  userId: null,
  email: "",
  syncing: false,
  error: "",
  lastSync: 0,
};
const listeners = new Set<() => void>();
function publish(patch: Partial<AccountState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
export function useAccount() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
}
let stopped = false;
let switching = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let syncing = false;
let again = false;
let threadSignatures = new Map<string, number>();
let memorySignatures = new Map<string, number>();
let settingsSignature = "";
const instructionStampKey = (userId: string | null) => `pi.instructions-saved.${userId ?? "local"}`;
function localInstructionStamp(userId: string | null): number {
  try {
    const value = Number(localStorage.getItem(instructionStampKey(userId)));
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
}
function setLocalInstructionStamp(userId: string | null, at: number) {
  try {
    localStorage.setItem(instructionStampKey(userId), String(at));
  } catch {
    /* the timestamp is best-effort and never blocks saving */
  }
}
let preferencesWrite: Promise<void> = Promise.resolve();
let guestBackup: ReturnType<typeof exportBackup> | null = null;
const asJson = (value: unknown) => value as Json;
function safeSettings() {
  const { apiKey: _key, ...settings } = getSettings();
  return settings;
}
function persistPreferences(userId: string) {
  const write = preferencesWrite
    .catch(() => {})
    .then(async () => {
      if (state.userId !== userId || currentWorkspace() !== userId || switching) {
        throw new Error("Your account changed. Please save again after signing in.");
      }
      const settings = safeSettings();
      const signature = JSON.stringify(settings);
      if (signature === settingsSignature) {
        localStorage.removeItem(`pi.preferences-dirty.${userId}`);
        return;
      }
      const savedAt = Math.max(Date.now(), localInstructionStamp(userId));
      const { error } = await supabase
        .from("pi_preferences")
        .upsert({ user_id: userId, settings: asJson(settings), updated_at: savedAt });
      if (error) throw error;
      if (state.userId === userId && currentWorkspace() === userId) {
        settingsSignature = signature;
        if (JSON.stringify(safeSettings()) === signature)
          localStorage.removeItem(`pi.preferences-dirty.${userId}`);
      }
    });
  preferencesWrite = write;
  return write;
}

/** Explicit saves wait for the preference write, not unrelated chat/file backups. */
export async function saveCustomInstructions(instructions: string): Promise<"local" | "cloud"> {
  if (switching || !state.ready)
    throw new Error("Your account is still loading. Please try saving in a moment.");
  updateSettings({ instructions });
  // Remember the exact save time so a stale cloud copy can never overwrite this edit.
  setLocalInstructionStamp(state.userId, Date.now());
  const userId = state.userId;
  if (!userId) return "local";
  try {
    await persistPreferences(userId);
    publish({ error: "" });
    return "cloud";
  } catch (error) {
    publish({
      error: "Your instructions are saved on this device, but the cloud save needs another try.",
    });
    throw new Error("Saved on this device. Cloud save couldn't finish—please try Save again.", {
      cause: error,
    });
  }
}
async function allRows(table: "chat_sessions" | "memories", userId: string) {
  const rows: unknown[] = [];
  for (let start = 0; ; start += 100) {
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .eq("user_id", userId)
      .order("id")
      .range(start, start + 99);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 100) return rows;
  }
}
async function pull(userId: string) {
  const [sessions, documents, preferences] = await Promise.all([
    allRows("chat_sessions", userId),
    allRows("memories", userId),
    supabase
      .from("pi_preferences")
      .select("settings,updated_at")
      .eq("user_id", userId)
      .maybeSingle(),
  ]);
  if (preferences.error) throw preferences.error;
  const threads: Thread[] = [];
  const messages: Record<string, PiUIMessage[]> = {};
  const importedIds: string[] = [];
  for (const value of sessions) {
    const row = value as {
      id: string;
      title: string;
      created_at: number;
      updated_at: number;
      pinned: boolean;
      messages: PiUIMessage[];
      deleted: boolean;
    };
    if (row.deleted) continue;
    importedIds.push(row.id);
    threads.push({
      id: row.id,
      title: row.title,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      pinned: row.pinned,
    });
    messages[row.id] = row.messages;
  }
  const memories = documents
    .filter((v) => !(v as { deleted: boolean }).deleted)
    .map((value) => {
      const row = value as {
        id: string;
        name: string;
        kind: Memory["kind"];
        text: string;
        added_at: number;
        characters: string[];
        purpose: string;
        pages: number | null;
      };
      return {
        id: row.id,
        name: row.name,
        kind: row.kind,
        text: row.text,
        addedAt: row.added_at,
        characters: row.characters,
        purpose: row.purpose === "style" ? ("style" as const) : ("memory" as const),
        ...(row.pages ? { pages: row.pages } : {}),
      };
    });
  // Merge instead of replacing local offline work. An older cloud copy cannot overwrite a newer local chat.
  const localMemories = getMemories();
  await importBackup({
    app: "personal-pi",
    threads,
    messages,
    memories: memories.filter(
      (m) => !localMemories.some((l) => l.id === m.id && l.addedAt >= m.addedAt),
    ),
  });
  // Remove cloud rows that the local merge dropped (duplicate sanctuary threads or the thread
  // promoted into the permanent sanctuary), so old copies never come back on the next sync.
  const localIds = new Set(getThreads().map((thread) => thread.id));
  for (const id of importedIds) {
    if (id === ETERNAL_THREAD_ID || localIds.has(id)) continue;
    await deleteCloudItem("chat_sessions", id).catch(() => {});
  }
  // If the merged sanctuary holds messages the cloud row does not have yet, push it back so the
  // other device receives them on its next pull.
  const sanctuaryRow = sessions.find((value) => {
    const row = value as { id: string; deleted: boolean };
    return row.id === ETERNAL_THREAD_ID && !row.deleted;
  }) as { messages?: PiUIMessage[] } | undefined;
  if (sanctuaryRow) {
    const cloudMessages = Array.isArray(sanctuaryRow.messages) ? sanctuaryRow.messages : [];
    const localMessages = loadMessages(ETERNAL_THREAD_ID);
    if (JSON.stringify(localMessages) !== JSON.stringify(cloudMessages)) {
      threadSignatures.delete(ETERNAL_THREAD_ID);
      touchThreadUpdatedAt(ETERNAL_THREAD_ID);
    }
  }
  if (preferences.data) {
    const settings = preferences.data.settings as Record<string, unknown>;
    const { apiKey: _key, ...safe } = settings;
    const cloudStamp = Math.max(
      Number(preferences.data.updated_at) || 0,
      typeof safe["instructionsSavedAt"] === "number" ? (safe["instructionsSavedAt"] as number) : 0,
    );
    const localStamp = localInstructionStamp(userId);
    const cloudText = typeof safe["instructions"] === "string" ? safe["instructions"] : "";
    const cloudInstructions = cloudText.trim() ? migrateInstructions(cloudText) : "";
    const current = safeSettings();
    const localText = String(current.instructions ?? "").trim();
    // Latest explicit save wins across devices. Equal times keep this device's saved words.
    const cloudIsNewer = Boolean(cloudInstructions) && (cloudStamp > localStamp || (!localText && cloudStamp > 0));
    // reminderDay is per-device delivery state; a cloud copy must never reset it and refire reminders.
    const { instructions: _incoming, reminderDay: _incomingReminderDay, ...incomingRest } = safe;
    const mergedSettings: Record<string, unknown> = { ...current, ...incomingRest };
    mergedSettings["instructions"] = cloudIsNewer ? cloudInstructions : current.instructions;
    if (cloudIsNewer) setLocalInstructionStamp(userId, cloudStamp);
    if (JSON.stringify(mergedSettings) !== JSON.stringify(current)) {
      updateSettings(mergedSettings as Partial<ReturnType<typeof safeSettings>>);
    }
    if (cloudIsNewer || !cloudInstructions) {
      settingsSignature = JSON.stringify(safeSettings());
      localStorage.removeItem(`pi.preferences-dirty.${userId}`);
    } else {
      // Local instructions are newer than the cloud copy: keep them and push them back.
      settingsSignature = "";
    }
  }
}
export async function syncNow() {
  const userId = state.userId;
  if (!userId || switching || stopped) return;
  if (syncing) {
    again = true;
    return;
  }
  syncing = true;
  publish({ syncing: true, error: "" });
  try {
    for (const thread of getThreads()) {
      if (threadSignatures.get(thread.id) === thread.updatedAt) continue;
      const { error } = await supabase.from("chat_sessions").upsert({
        user_id: userId,
        id: thread.id,
        title: thread.title,
        created_at: thread.createdAt,
        updated_at: thread.updatedAt,
        pinned: thread.pinned ?? false,
        messages: asJson(loadMessages(thread.id)),
        deleted: false,
      });
      if (error) throw error;
      threadSignatures.set(thread.id, thread.updatedAt);
    }
    for (const memory of getMemories()) {
      if (memorySignatures.get(memory.id) === memory.addedAt) continue;
      let sourcePath: string | undefined;
      if (memory.sourceUrl) {
        const blob = await fetch(memory.sourceUrl).then((r) => r.blob());
        sourcePath = `${userId}/${memory.id}/${safeEncodeURIComponent(memory.name)}`;
        const { error } = await supabase.storage
          .from("pi-memory-files")
          .upload(sourcePath, blob, { upsert: true, contentType: memory.sourceType || blob.type });
        if (error) throw error;
      }
      const { error } = await supabase.from("memories").upsert({
        user_id: userId,
        id: memory.id,
        name: memory.name,
        kind: memory.kind,
        text: memory.text,
        added_at: memory.addedAt,
        characters: asJson(memory.characters ?? []),
        purpose: memory.purpose ?? "memory",
        ...(memory.pages ? { pages: memory.pages } : {}),
        ...(sourcePath ? { source_path: sourcePath } : {}),
        deleted: false,
      });
      if (error) throw error;
      memorySignatures.set(memory.id, memory.addedAt);
    }
    await persistPreferences(userId);
    publish({ lastSync: Date.now() });
  } catch (error) {
    publish({
      error: error instanceof Error ? error.message : "Sync failed. Your local copy is still here.",
    });
  } finally {
    syncing = false;
    publish({ syncing: false });
    if (again) {
      again = false;
      void syncNow();
    }
  }
}
let pulling = false;
let pullQueued = false;
/** Pulls the latest cloud copy now (on open, focus, timer and before sending) and pushes merged work. */
export async function pullLatest() {
  const userId = state.userId;
  if (!userId || switching || stopped) return;
  if (pulling || syncing) {
    pullQueued = true;
    return;
  }
  pulling = true;
  let pulled = false;
  try {
    await pull(userId);
    pulled = true;
  } catch {
    // A background refresh never interrupts; the next focus, send or timer retries.
  } finally {
    pulling = false;
    if (pulled) publish({ lastSync: Date.now() });
    const runAgain = pullQueued;
    pullQueued = false;
    if (runAgain) void pullLatest();
    else void syncNow();
  }
}

export async function backUpGuest() {
  if (!state.userId || !guestBackup) return;
  await importBackup(guestBackup);
  await syncNow();
}
export function hasGuestBackup() {
  return Boolean(guestBackup?.threads.length || guestBackup?.memories.length);
}
export async function deleteCloudItem(table: "memories" | "chat_sessions", id: string) {
  if (!state.userId) return;
  const { error } = await supabase
    .from(table)
    .update({ deleted: true })
    .eq("user_id", state.userId)
    .eq("id", id);
  if (error) throw error;
}
let started = false;
export function startAccountSync() {
  if (started) return;
  started = true;
  stopped = false;
  const transition = async () => {
    if (switching) return;
    switching = true;
    try {
      const { data } = await supabase.auth.getUser();
      const user = data.user;
      if (user?.id !== currentWorkspace()) {
        if (!currentWorkspace() && user) guestBackup = exportBackup();
        publish({ ready: false });
        await switchWorkspace(user?.id ?? null);
        threadSignatures = new Map();
        memorySignatures = new Map();
        settingsSignature = "";
      }
      publish({ userId: user?.id ?? null, email: user?.email ?? "", error: "" });
      if (user) await pull(user.id);
    } catch (error) {
      publish({ error: error instanceof Error ? error.message : "Account sync unavailable." });
    } finally {
      switching = false;
      publish({ ready: true });
      void syncNow();
    }
  };
  supabase.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED")
      setTimeout(() => void transition(), 0);
  });
  subscribeLocal(() => {
    if (!state.userId || switching) return;
    if (JSON.stringify(safeSettings()) !== settingsSignature) {
      localStorage.setItem(`pi.preferences-dirty.${state.userId}`, "1");
    }
    clearTimeout(timer);
    timer = setTimeout(() => void syncNow(), 1200);
  });
  window.addEventListener("online", () => void pullLatest());
  window.addEventListener("focus", () => void pullLatest());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void pullLatest();
  });
  // Light background refresh keeps two open devices in step without any manual action.
  setInterval(() => {
    if (document.visibilityState === "visible") void pullLatest();
  }, 8000);
  void transition();
}
