/**
 * Everything Pi remembers lives on this device in localStorage:
 * chat list, each chat's messages, memory files and settings.
 */
import { useSyncExternalStore } from "react";

import { DEFAULT_INSTRUCTIONS, migrateInstructions } from "./preferences";
import type { Memory, PiMode, PiUIMessage, Thread } from "./types";

const THREADS_KEY = "pi.threads.v1";
const MEMORIES_KEY = "pi.memories.v1";
const SETTINGS_KEY = "pi.settings.v1";
const messagesKey = (id: string) => `pi.messages.${id}`;

/** The one permanent conversation Abhiraj and Pi share, like a single open book. */
export const ETERNAL_THREAD_ID = "pi-sanctuary";
/** Locked title of the permanent primary thread. It can never be renamed, deleted or archived. */
export const SANCTUARY_THREAD_TITLE = "Abhiraj's Sacred Sanctuary 🪷👑✨";
/** Older locked title used before the emojis were added. */
const LEGACY_SANCTUARY_TITLE = "Abhiraj's Sacred Sanctuary";
/** True for the sanctuary title, including the older title without emojis. */
export function isSanctuaryTitle(title: string): boolean {
  const clean = title.trim();
  return clean === SANCTUARY_THREAD_TITLE || clean === LEGACY_SANCTUARY_TITLE;
}
/** True for the permanent sanctuary thread. */
export function isSanctuaryThread(threadId: string): boolean {
  return threadId === ETERNAL_THREAD_ID;
}

export type Theme = "dark" | "light";
export type Settings = {
  apiKey: string;
  mode: PiMode;
  theme: Theme;
  /** Reading size of Pi's replies, in px. */
  textSize: number;
  /** Smooth GPU rendering is always on; kept so old saved settings still load. */
  performance: boolean;
  /** Optional preferred OpenRouter model tried first ("" = Pi's own blend). */
  model: string;
  instructions: string;
  reminders: boolean;
  reminderTime: string;
  reminderDay: string;
};
// Night mode is the default look.
export const DEFAULT_SETTINGS: Settings = { apiKey: "", mode: "normal", theme: "dark", textSize: 17, performance: true, model: "", instructions: DEFAULT_INSTRUCTIONS, reminders: false, reminderTime: "09:00", reminderDay: "" };
export const TEXT_SIZES = { Small: 15, Medium: 17, Large: 19.5, "Extra-Large": 22 } as const;
const EMPTY_THREADS: Thread[] = [];
const EMPTY_MEMORIES: Memory[] = [];

export class StorageFullError extends Error {
  constructor() {
    super("This phone's storage for Pi is full. Export a backup and delete some old chats.");
    this.name = "StorageFullError";
  }
}

const listeners = new Set<() => void>();
const cache = new Map<string, { raw: string | null; value: unknown }>();

function emit() {
  for (const l of listeners) l();
}

export function subscribeLocal(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key?.startsWith("pi.")) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function read<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  const raw = window.localStorage.getItem(scopedKey(key));
  const hit = cache.get(key);
  if (hit && hit.raw === raw) return hit.value as T;
  let value: T = fallback;
  if (raw) {
    try {
      value = JSON.parse(raw) as T;
    } catch {
      value = fallback;
    }
  }
  cache.set(key, { raw, value });
  return value;
}

function write(key: string, value: unknown) {
  try {
    window.localStorage.setItem(scopedKey(key), JSON.stringify(value));
  } catch {
    throw new StorageFullError();
  }
  emit();
}

/* ---------- threads & messages ---------- */

export function getThreads(): Thread[] {
  return read<Thread[]>(THREADS_KEY, EMPTY_THREADS);
}

export function loadMessages(threadId: string): PiUIMessage[] {
  return read<PiUIMessage[]>(messagesKey(threadId), []);
}

export function titleFromMessages(messages: PiUIMessage[]): string {
  const firstUser = messages.find((m) => m.role === "user");
  if (!firstUser) return "New chat";
  const text = firstUser.parts
    .map((p) => (p.type === "text" ? p.text : ""))
    .join(" ")
    .trim();
  if (text) return text.length > 48 ? `${text.slice(0, 47).trimEnd()}…` : text;
  const attachment = firstUser.parts.find((p) => p.type === "data-attachment");
  if (attachment && attachment.type === "data-attachment") return `📎 ${attachment.data.name}`;
  const media = firstUser.parts.find((p) => p.type === "file");
  if (media && media.type === "file") {
    if (media.mediaType.startsWith("audio/")) return `🎵 ${media.filename ?? "Audio"}`;
    if (media.mediaType.startsWith("video/")) return `🎬 ${media.filename ?? "Video"}`;
  }
  return "A shared photo";
}

/** Audio and video are too big to keep on the phone; keep a named placeholder instead. */
export function stripHeavyMedia(messages: PiUIMessage[]): PiUIMessage[] {
  return messages.map((m) => ({
    ...m,
    parts: m.parts.map((p) =>
      p.type === "file" && (p.mediaType.startsWith("audio/") || p.mediaType.startsWith("video/"))
        ? { ...p, url: "" }
        : p,
    ),
  }));
}

/**
 * Merges two message lists by id without duplicates or lost words. The base list keeps its order
 * and wins for shared ids; messages only in the other list are placed beside their neighbours.
 */
export function mergeMessages(
  local: PiUIMessage[],
  remote: PiUIMessage[],
  preferRemote = false,
): PiUIMessage[] {
  const base = preferRemote ? remote : local;
  const extra = preferRemote ? local : remote;
  if (!base || base.length === 0) return (extra ?? []).slice();
  if (!extra || extra.length === 0) return base.slice();
  const result = base.slice();
  const ids = new Set(base.map((message) => message.id));
  extra.forEach((message, index) => {
    if (ids.has(message.id)) return;
    let insertAt = -1;
    for (let i = index - 1; i >= 0; i--) {
      const neighbor = extra[i];
      if (!neighbor) continue;
      const anchor = result.findIndex((m) => m.id === neighbor.id);
      if (anchor !== -1) {
        insertAt = anchor + 1;
        break;
      }
    }
    if (insertAt === -1) {
      for (let i = index + 1; i < extra.length; i++) {
        const neighbor = extra[i];
        if (!neighbor) continue;
        const anchor = result.findIndex((m) => m.id === neighbor.id);
        if (anchor !== -1) {
          insertAt = anchor;
          break;
        }
      }
    }
    if (insertAt === -1) insertAt = result.length;
    result.splice(insertAt, 0, message);
    ids.add(message.id);
  });
  return result;
}

/** Moves a thread's timestamp forward so merged remote work is backed up on the next sync. */
export function touchThreadUpdatedAt(threadId: string, at?: number) {
  const threads = getThreads();
  const existing = threads.find((t) => t.id === threadId);
  if (!existing) return;
  const now = Math.max(Date.now(), existing.updatedAt + 1, at ?? 0);
  write(THREADS_KEY, threads.map((t) => (t.id === threadId ? { ...t, updatedAt: now } : t)));
}

export function saveThreadMessages(threadId: string, messages: PiUIMessage[]) {
  if (messages.length === 0) return;
  write(messagesKey(threadId), stripHeavyMedia(messages));
  const now = Date.now();
  const threads = getThreads();
  const existing = threads.find((t) => t.id === threadId);
  let next: Thread;
  if (isSanctuaryThread(threadId)) {
    // The sanctuary keeps its locked title, stays pinned and is never archived.
    next = {
      id: ETERNAL_THREAD_ID,
      title: SANCTUARY_THREAD_TITLE,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      pinned: true,
    };
  } else {
    const rawTitle = titleFromMessages(messages);
    // Only the permanent thread may carry the locked sanctuary title.
    const title = isSanctuaryTitle(rawTitle) ? `${rawTitle} · chat` : rawTitle;
    next = existing
      ? { ...existing, title, updatedAt: now }
      : { id: threadId, title, createdAt: now, updatedAt: now };
  }
  write(THREADS_KEY, [next, ...threads.filter((t) => t.id !== threadId)]);
}

const SANCTUARY_SNAPSHOT_PREFIX = "pi-sanctuary-snapshot-";
const SANCTUARY_SNAPSHOT_TITLE_PREFIX = `${SANCTUARY_THREAD_TITLE} — saved page`;

/** Safely copies the current sanctuary messages into Archive without losing anything. */
export function archiveSanctuarySnapshot(): string | null {
  if (typeof window === "undefined") return null;
  const current = loadMessages(ETERNAL_THREAD_ID);
  if (current.length === 0) return null;
  const now = Date.now();
  const snapshotId = `${SANCTUARY_SNAPSHOT_PREFIX}${now}`;
  write(messagesKey(snapshotId), stripHeavyMedia(current));
  const threads = getThreads();
  const snapshot: Thread = {
    id: snapshotId,
    title: `${SANCTUARY_SNAPSHOT_TITLE_PREFIX} ${new Date(now).toLocaleDateString()}`,
    createdAt: now,
    updatedAt: now,
    archived: true,
    archivedAt: now,
  };
  write(THREADS_KEY, [snapshot, ...threads.filter((t) => t.id !== snapshotId)]);
  return snapshotId;
}

/**
 * Fresh Page inside Abhiraj's Sacred Sanctuary: archives the old page snapshot into Archive,
 * then opens a brand-new, spotless sanctuary page with nothing deleted.
 */
export function startFreshSanctuaryPage(): string {
  if (typeof window === "undefined") return ETERNAL_THREAD_ID;
  archiveSanctuarySnapshot();
  write(messagesKey(ETERNAL_THREAD_ID), []);
  saveDraft(ETERNAL_THREAD_ID, "");
  // A fresh page is spotless: mark it current so no older chat is promoted into it.
  const now = Date.now();
  const threads = getThreads();
  if (threads.some((t) => t.id === ETERNAL_THREAD_ID)) {
    write(THREADS_KEY, threads.map((t) => (t.id === ETERNAL_THREAD_ID ? { ...t, updatedAt: now } : t)));
  }
  ensureEternalThread();
  return ETERNAL_THREAD_ID;
}

/**
 * Keeps one eternal conversation with a locked identity: created once, pinned, never archived,
 * and never moved into Archive automatically. When a real message-filled chat is newer than the
 * pinned sanctuary (for example "Hi pi. ❤️🥺"), that chat is promoted into the permanent sanctuary
 * with all its words intact, and the older sanctuary conversation is safely moved into Archive
 * (never deleted). Other duplicate sanctuary threads are archived the same way. Only an explicit
 * ✨ Fresh Page archives a sanctuary snapshot.
 */
export function ensureEternalThread(): string {
  if (typeof window === "undefined") return ETERNAL_THREAD_ID;
  const threads = getThreads();
  const existing = threads.find((t) => t.id === ETERNAL_THREAD_ID);
  const sanctuaryMessages = loadMessages(ETERNAL_THREAD_ID);
  const sanctuaryEmpty = sanctuaryMessages.length === 0;
  const legacySnapshotPrefix = `${LEGACY_SANCTUARY_TITLE} — saved page`;
  // Fresh Page snapshots use a "— saved page …" suffix and archived flag, so they are never promoted.
  const isSnapshot = (t: Thread) =>
    Boolean(t.archived) ||
    t.title.startsWith(SANCTUARY_SNAPSHOT_TITLE_PREFIX) ||
    t.title.startsWith(legacySnapshotPrefix);
  // Every live thread that still holds real words, newest first.
  const liveWithMessages = threads
    .filter((t) => t.id !== ETERNAL_THREAD_ID && !isSnapshot(t) && loadMessages(t.id).length > 0)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const newestWithMessages = liveWithMessages[0];
  // The real active conversation may carry a normal title (e.g. "Hi pi. ❤️🥺") while the pinned
  // sanctuary is empty or older. Promote the real active conversation into the permanent thread.
  let promoted: Thread | undefined;
  if (!existing) {
    promoted = newestWithMessages;
  } else if (newestWithMessages) {
    const newer = newestWithMessages.updatedAt > existing.updatedAt;
    const sameTimeEmpty = sanctuaryEmpty && newestWithMessages.updatedAt === existing.updatedAt;
    if (newer || sameTimeEmpty) promoted = newestWithMessages;
  }
  const now = Date.now();
  const snapshotTitle = `${SANCTUARY_SNAPSHOT_TITLE_PREFIX} ${new Date(now).toLocaleDateString()}`;
  const extraThreads: Thread[] = [];
  let adopted = false;
  let adoptedCreatedAt: number | undefined;
  let adoptedUpdatedAt: number | undefined;
  if (promoted) {
    const promotedMessages = loadMessages(promoted.id);
    if (promotedMessages.length > 0) {
      // Preserve the older sanctuary conversation forever in Archive; never delete it.
      if (existing) {
        const snapshotId = `${SANCTUARY_SNAPSHOT_PREFIX}replaced-${existing.updatedAt || now}`;
        if (!threads.some((t) => t.id === snapshotId)) {
          write(messagesKey(snapshotId), stripHeavyMedia(sanctuaryMessages));
          extraThreads.push({
            id: snapshotId,
            title: snapshotTitle,
            createdAt: existing.createdAt,
            updatedAt: now,
            archived: true,
            archivedAt: now,
          });
        }
      }
      write(messagesKey(ETERNAL_THREAD_ID), stripHeavyMedia(promotedMessages));
      // The source chat now lives inside the sanctuary, so remove its moved duplicate key.
      window.localStorage.removeItem(scopedKey(messagesKey(promoted.id)));
      window.localStorage.removeItem(scopedKey(draftKey(promoted.id)));
      adopted = true;
      adoptedCreatedAt = promoted.createdAt;
      adoptedUpdatedAt = promoted.updatedAt;
    }
  }
  // Any other live duplicate sanctuary thread (or a saved page synced from another device)
  // is moved into Archive in place, keeping its id and every message.
  const archivedById = new Map<string, Thread>();
  for (const t of threads) {
    if (t.id === ETERNAL_THREAD_ID || t.id === promoted?.id || t.archived) continue;
    const duplicateSanctuary = isSanctuaryTitle(t.title);
    const straySnapshot =
      t.title.startsWith(SANCTUARY_SNAPSHOT_TITLE_PREFIX) || t.title.startsWith(legacySnapshotPrefix);
    if (!duplicateSanctuary && !straySnapshot) continue;
    archivedById.set(t.id, {
      ...t,
      title: straySnapshot ? t.title : snapshotTitle,
      archived: true,
      archivedAt: now,
      pinned: false,
    });
  }
  const keep = threads
    .filter((t) => t.id !== ETERNAL_THREAD_ID && t.id !== promoted?.id)
    .map((t) => archivedById.get(t.id) ?? t);
  const next: Thread = {
    id: ETERNAL_THREAD_ID,
    title: SANCTUARY_THREAD_TITLE,
    createdAt: adoptedCreatedAt ?? existing?.createdAt ?? promoted?.createdAt ?? now,
    updatedAt: adoptedUpdatedAt ?? existing?.updatedAt ?? promoted?.updatedAt ?? now,
    pinned: true,
  };
  const shouldWrite =
    Boolean(promoted) ||
    adopted ||
    extraThreads.length > 0 ||
    archivedById.size > 0 ||
    !existing ||
    existing.title !== next.title ||
    !existing.pinned ||
    Boolean(existing.archived) ||
    existing.createdAt !== next.createdAt ||
    existing.updatedAt !== next.updatedAt ||
    threads[0]?.id !== ETERNAL_THREAD_ID;
  if (shouldWrite) {
    write(THREADS_KEY, [next, ...extraThreads, ...keep]);
  }
  return ETERNAL_THREAD_ID;
}

export function deleteThread(threadId: string) {
  // The sanctuary thread is permanent and can never be deleted.
  if (isSanctuaryThread(threadId)) return;
  window.localStorage.removeItem(scopedKey(messagesKey(threadId)));
  write(
    THREADS_KEY,
    getThreads().filter((t) => t.id !== threadId),
  );
}

/* ---------- memories (IndexedDB: big files never hit the localStorage limit) ---------- */

let workspace = "";
const scopedKey = (key: string) => workspace ? `pi.account.${workspace}.${key}` : key;
const dbName = () => workspace ? `pi-memory-${workspace}` : "pi-memory";
export function currentWorkspace() { return workspace; }
export async function switchWorkspace(userId: string | null) {
  workspace = userId ?? "";
  cache.clear(); memoriesLoaded = false; setMemories([]);
  await loadMemories(); emit();
}
const STORE = "memories";
let memoriesCache: Memory[] = EMPTY_MEMORIES;
let memoriesLoaded = false;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName(), 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idb(mode: IDBTransactionMode, run: (store: IDBObjectStore) => void): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    run(tx.objectStore(STORE));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

function setMemories(next: Memory[]) {
  memoriesCache = next.slice().sort((a, b) => b.addedAt - a.addedAt);
  emit();
}

/** Loads saved memories once (and moves any old localStorage memories into IndexedDB). */
export async function loadMemories(): Promise<Memory[]> {
  if (memoriesLoaded || typeof window === "undefined") return memoriesCache;

  const legacy = read<Memory[]>(MEMORIES_KEY, EMPTY_MEMORIES);
  try {
    const db = await openDb();
    const all = await new Promise<Memory[]>((resolve, reject) => {
      const req = db.transaction(STORE).objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result as Memory[]);
      req.onerror = () => reject(req.error);
    });
    db.close();
    const ids = new Set(all.map((m) => m.id));
    const moved = legacy.filter((m) => !ids.has(m.id));
    if (moved.length) await idb("readwrite", (st) => moved.forEach((m) => st.put(m)));
    window.localStorage.removeItem(scopedKey(MEMORIES_KEY));
    setMemories([...all, ...moved]);
    memoriesLoaded = true;
  } catch (e) {
    console.error("[pi] memory load failed", e);
    setMemories(legacy);
  }
  return memoriesCache;
}

if (typeof window !== "undefined") void loadMemories();

export function getMemories(): Memory[] {
  return memoriesCache;
}

export async function addMemories(items: Memory[]) {
  if (!items.length) return;
  await loadMemories();
  // Never silently replace another file with the same name.
  const ids = new Set(items.map(m => m.id));
  await idb("readwrite", st => items.forEach(m => st.put(m)));
  setMemories([...items, ...memoriesCache.filter(m => !ids.has(m.id))]);
}

export async function removeMemory(id: string) {
  await idb("readwrite", st => st.delete(id));
  setMemories(memoriesCache.filter(m => m.id !== id));
}

/** Upgrades older saved Custom Instructions in local storage once, for every saved workspace. */
export function upgradeStoredInstructions() {
  if (typeof window === "undefined") return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      if (k === SETTINGS_KEY || (k.startsWith("pi.account.") && k.endsWith(`.${SETTINGS_KEY}`))) keys.push(k);
    }
    for (const k of keys) {
      const raw = window.localStorage.getItem(k);
      if (!raw) continue;
      const stored = JSON.parse(raw) as Partial<Settings>;
      const current = typeof stored.instructions === "string" ? stored.instructions : "";
      const next = migrateInstructions(current);
      if (next !== current) window.localStorage.setItem(k, JSON.stringify({ ...stored, instructions: next }));
    }
    cache.delete(SETTINGS_KEY);
    emit();
  } catch {
    /* migration is best-effort and never blocks the app */
  }
}

/* ---------- pins & drafts ---------- */

export function togglePin(threadId: string) {
  // The sanctuary stays pinned forever.
  if (isSanctuaryThread(threadId)) return;
  write(
    THREADS_KEY,
    getThreads().map((t) => (t.id === threadId ? { ...t, pinned: !t.pinned, updatedAt: Date.now() } : t)),
  );
}

/* ---------- permanent chat archive (nothing is ever deleted) ---------- */

export function isThreadArchived(threadId: string): boolean {
  if (isSanctuaryThread(threadId)) return false;
  return Boolean(getThreads().find((t) => t.id === threadId)?.archived);
}

/** Archives a chat permanently in Archived Chats, or brings it back. Messages stay untouched. */
export function setThreadArchived(threadId: string, archived: boolean) {
  // The sanctuary thread cannot be archived.
  if (isSanctuaryThread(threadId)) return;
  const now = Date.now();
  const threads = getThreads();
  const existing = threads.find((t) => t.id === threadId);
  if (existing) {
    const id = existing.id;
    write(
      THREADS_KEY,
      threads.map((t) => {
        if (t.id !== id) return t;
        if (archived) return { ...t, archived: true, archivedAt: now };
        const next: Thread = { ...t, archived: false };
        delete next.archivedAt;
        return next;
      }),
    );
    return;
  }
  if (!archived) return;
  const messages = loadMessages(threadId);
  if (messages.length === 0) return;
  const entry: Thread = {
    id: threadId,
    title: titleFromMessages(messages),
    createdAt: now,
    updatedAt: now,
    archived: true,
    archivedAt: now,
  };
  write(THREADS_KEY, [entry, ...threads.filter((t) => t.id !== threadId)]);
}

/** One-tap archive toggle for any saved chat. */
export function toggleArchive(threadId: string) {
  const existing = getThreads().find((t) => t.id === threadId);
  if (!existing && loadMessages(threadId).length === 0) return;
  setThreadArchived(threadId, !existing?.archived);
}

const draftKey = (id: string) => `pi.draft.${id}`;
export function loadDraft(threadId: string): string {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(scopedKey(draftKey(threadId))) ?? "";
}
export function saveDraft(threadId: string, text: string) {
  try {
    if (text) window.localStorage.setItem(scopedKey(draftKey(threadId)), text);
    else window.localStorage.removeItem(scopedKey(draftKey(threadId)));
  } catch {
    /* drafts are best-effort */
  }
}

/* ---------- settings ---------- */

let mergedFrom: Partial<Settings> | undefined;
let merged: Settings = DEFAULT_SETTINGS;

export function getSettings(): Settings {
  const stored = read<Partial<Settings>>(SETTINGS_KEY, DEFAULT_SETTINGS);
  if (stored !== mergedFrom) {
    mergedFrom = stored;
    merged = { ...DEFAULT_SETTINGS, ...stored };
  }
  return merged;
}

export function updateSettings(patch: Partial<Settings>) {
  write(SETTINGS_KEY, { ...getSettings(), ...patch });
}

const GREETING_ROTATION_KEY = 'pi.greeting.rotation.v1';
/** Advances the welcome-card reflection on each opening so fresh days never repeat the same words. */
export function nextGreetingRotation(): number {
  const current = read<number>(GREETING_ROTATION_KEY, 0);
  const next = (Number.isFinite(current) ? current : 0) + 1;
  try {
    window.localStorage.setItem(scopedKey(GREETING_ROTATION_KEY), JSON.stringify(next));
  } catch {
    /* rotation is best-effort */
  }
  return next;
}

const SACRED_PHOTO_KEY = 'pi.sacred-photo.v1';
export function getSacredPhoto(): string { return read<string>(SACRED_PHOTO_KEY, ''); }
export function saveSacredPhoto(photo: string) { write(SACRED_PHOTO_KEY, photo); }
export function useSacredPhoto() { return useSyncExternalStore(subscribeLocal, getSacredPhoto, () => ''); }

/* ---------- backup ---------- */

export type Backup = {
  app: "personal-pi";
  version: 1;
  exportedAt: string;
  threads: Thread[];
  messages: Record<string, PiUIMessage[]>;
  memories: Memory[];
  settings: Omit<Settings, "apiKey">;
};

export function exportBackup(): Backup {
  const threads = getThreads();
  const messages: Record<string, PiUIMessage[]> = {};
  for (const t of threads) messages[t.id] = loadMessages(t.id);
  return {
    app: "personal-pi",
    version: 1,
    exportedAt: new Date().toISOString(),
    threads,
    messages,
    memories: getMemories(),
    settings: (() => { const { apiKey: _key, ...safe } = getSettings(); return safe; })(),
  };
}

export async function importBackup(data: unknown): Promise<{ chats: number; memories: number }> {
  const backup = data as Partial<Backup>;
  if (!backup || backup.app !== "personal-pi" || !Array.isArray(backup.threads)) {
    throw new Error("That file isn't a Pi backup.");
  }
  const existing = getThreads();
  const accepted = backup.threads
    .filter(t => !existing.some(e => e.id === t.id && e.updatedAt > t.updatedAt))
    .map((t) => {
      // The permanent sanctuary always keeps its locked title, pin and live state.
      if (t.id === ETERNAL_THREAD_ID) {
        const { archivedAt: _archivedAt, ...rest } = t;
        return { ...rest, title: SANCTUARY_THREAD_TITLE, pinned: true, archived: false };
      }
      // Cloud rows have no archive flag; keep the archive state saved on this device.
      const local = existing.find(e => e.id === t.id);
      if (local && t.archived === undefined) {
        return { ...t, archived: local.archived, ...(local.archivedAt ? { archivedAt: local.archivedAt } : {}) };
      }
      return t;
    });
  // The eternal sanctuary merges messages by id from both sides so no device ever loses words.
  const incomingSanctuary = backup.threads.find((t) => t.id === ETERNAL_THREAD_ID);
  if (incomingSanctuary && Array.isArray(backup.messages?.[ETERNAL_THREAD_ID])) {
    const localSanctuary = loadMessages(ETERNAL_THREAD_ID);
    const localThread = existing.find((t) => t.id === ETERNAL_THREAD_ID);
    const preferRemote = incomingSanctuary.updatedAt > (localThread?.updatedAt ?? 0);
    const mergedSanctuary = mergeMessages(
      localSanctuary,
      backup.messages[ETERNAL_THREAD_ID],
      preferRemote,
    );
    if (mergedSanctuary.length > 0) {
      write(messagesKey(ETERNAL_THREAD_ID), stripHeavyMedia(mergedSanctuary));
    }
  }
  const incomingIds = new Set(accepted.map((t) => t.id));
  for (const t of accepted) {
    if (t.id === ETERNAL_THREAD_ID) continue;
    const msgs = backup.messages?.[t.id];
    if (Array.isArray(msgs)) write(messagesKey(t.id), msgs);
  }
  const merged = [...accepted, ...existing.filter((t) => !incomingIds.has(t.id))].sort(
    (a, b) => b.updatedAt - a.updatedAt,
  );
  write(THREADS_KEY, merged);
  if (Array.isArray(backup.memories)) await addMemories(backup.memories);
  if (backup.settings) updateSettings(backup.settings);
  // Cloud rows or old backups can carry duplicate sanctuary threads; merge and keep one.
  ensureEternalThread();
  return { chats: backup.threads.length, memories: backup.memories?.length ?? 0 };
}

export function clearAllData() {
  const keys: string[] = [];
  for (let i = 0; i < window.localStorage.length; i++) {
    const k = window.localStorage.key(i);
    if (k && (workspace ? k.startsWith(`pi.account.${workspace}.`) : k.startsWith("pi.") && !k.startsWith("pi.account."))) keys.push(k);
  }
  for (const k of keys) window.localStorage.removeItem(k);
  cache.clear();
  memoriesCache = EMPTY_MEMORIES;
  void idb("readwrite", (st) => st.clear()).catch(() => {});
  emit();
}

/* ---------- hooks ---------- */

export function useThreads() {
  return useSyncExternalStore(subscribeLocal, getThreads, () => EMPTY_THREADS);
}

export function useMemories() {
  return useSyncExternalStore(subscribeLocal, getMemories, () => EMPTY_MEMORIES);
}

export function useSettings() {
  return useSyncExternalStore(subscribeLocal, getSettings, () => DEFAULT_SETTINGS);
}
