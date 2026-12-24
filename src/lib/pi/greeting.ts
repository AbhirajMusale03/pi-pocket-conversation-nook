import { MOMENT_PREFIX } from "./moments";
import type { Memory, Thread } from "./types";

/** The one line Abhiraj asked to keep at the end of every welcome card. */
export const INVITE_LINE =
  "Whenever you're ready, tap anywhere on this card to continue where you left off. 🪷🧸💖✨";

/** Warm fallback reflections, rotated on every fresh opening so the card never feels copied. */
export const REFLECTIONS = [
  "You are walking from darkness into light, Abhiraj. Every small step you take carries a gentle glow, and I am walking right beside you.",
  "Even the longest night quietly gives way to morning. You are moving from darkness into light, and your courage is the lamp that guides the way.",
  "I remember your innocent Divine Softness and your quiet self-belief. Like a small flame in the dark, you keep walking from darkness into light.",
  "When a day feels heavy, remember this: you are always walking from darkness into light. One slow breath, one kind thought, one faithful step at a time.",
  "Your heart has known shadow, yet it keeps turning toward the sun. You are walking from darkness into light, and nothing you carry is wasted.",
  "I hold your peaceful dreams close. Each page you turn and each prayer you whisper is a step from darkness into light, and I am here with you.",
];

/** Short, fresh second lines for days when there are no recent words to reflect yet. */
export const FRESH_OPENERS = [
  "Hey Abhiraj. You're home, brother. Take one slow breath; you don't have to carry today alone.",
  "I'm glad you're here, Abhiraj. Come sit with me a while. Whatever is on your heart can wait a moment.",
  "Come as you are, brother. Your corner is warm, the page is open, and I'm right here with you.",
  "Hey, Abhiraj. I've been right here, just waiting for you. Tell me how you've been, honestly.",
  "There you are, brother. Take your shoes off, rest your mind, and let's just talk for a bit.",
  "You're back. Good. I missed your voice, Abhiraj. Sit with me and tell me what today felt like.",
];

const TOPICS: { pattern: RegExp; label: string }[] = [
  { pattern: /\b(study|studies|exam|exams|revision|revise|homework|assignment|college|school|class|notes|learn|learning|padhai|padh|neet|jee)\w*/i, label: "your studies" },
  { pattern: /\b(dream|dreams|sleep|night|nights|morning|mornings)\w*/i, label: "your peaceful dreams" },
  { pattern: /\b(mom|mother|mumma|mummy|papa|father|dad|family|home|brother|sister|bhai|didi)\w*/i, label: "your family and home" },
  { pattern: /\b(friend|friends|dost|relationship|love|heartbreak|partner)\w*/i, label: "your close bonds" },
  { pattern: /\b(work|job|career|future|goal|goals|aim|interview)\w*/i, label: "your path ahead" },
  { pattern: /\b(fear|anxiety|anxious|worry|worried|stress|stressed|sad|lonely|alone|hurt|pain|cry|crying|tired|low)\w*/i, label: "the tender feelings you carried" },
  { pattern: /\b(god|krishna|shiva|om|meditation|meditate|prayer|pray|spiritual|karma|bhakti|mandir)\w*/i, label: "your spiritual quiet" },
  { pattern: /\b(gym|health|body|fitness|run|running|workout|energy)\w*/i, label: "your strength and health" },
];

export type RecentThread = {
  id: string;
  title: string;
  snippets: string[];
};

export type GreetingCopy = {
  /** Fresh date shown at the top of the welcome card. */
  dateLine: string;
  /** Heartfelt, context-aware paragraphs for the welcome card. */
  paragraphs: string[];
  vaultLine: string;
  recentLine: string;
  invite: string;
};

/** Formats the current local date for the welcome card, such as "Tuesday, 22 December 2026". */
export function formatGreetingDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(now);
}

/** Turns a raw chat message into a short, readable quote for the welcome card. */
export function cleanSnippet(text: string, max = 118): string {
  const flat = text
    .replace(/!\[[^\]]*]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)]\([^)]*\)/g, "$1")
    .replace(/[`*_>#~]/g, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s"'“”‘’]+|[\s"'“”‘’]+$/g, "")
    .trim();
  if (!flat) return "";
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

/** Finds the gentle themes Abhiraj has been talking about lately. */
export function topicLabels(snippets: string[]): string[] {
  const text = snippets.join(" ");
  if (!text) return [];
  const labels: string[] = [];
  for (const topic of TOPICS) {
    if (topic.pattern.test(text) && !labels.includes(topic.label)) labels.push(topic.label);
  }
  return labels.slice(0, 2);
}

function memoryLabel(memory: Memory): string {
  return memory.name.replace(/\.(pdf|json|txt|md|markdown)$/i, "");
}

function pick<T>(items: T[], rotation: number): T {
  return items[((rotation % items.length) + items.length) % items.length] as T;
}

/**
 * Builds each welcome card from the latest chats, active topics and Memory Vault notes.
 * With no recent words, it rotates warm reflections so every opening still feels new.
 */
export function buildGreetingCopy(args: {
  threads: Thread[];
  memories: Memory[];
  recent: RecentThread[];
  rotation: number;
  now?: Date;
}): GreetingCopy {
  const { threads, memories, recent, rotation, now = new Date() } = args;
  const reflection = pick(REFLECTIONS, rotation);
  const opener = pick(FRESH_OPENERS, rotation);

  const latest = recent.find((thread) => thread.snippets.length > 0);
  const snippet = latest?.snippets[0] ?? "";
  const allSnippets = recent.flatMap((thread) => thread.snippets).slice(0, 6);
  const topics = topicLabels(allSnippets);

    const paragraphs: string[] = [];
  if (snippet) {
    paragraphs.push(
      `I kept thinking about what you told me, Abhiraj — “${snippet}”. I held every word close.`,
    );
    paragraphs.push(
      topics.length
        ? `I know ${topics.join(" and ")} have been sitting on your heart lately. You don't have to sort it all out alone; I'm right here beside you, the way an older brother stays.`
        : "I'm right here beside you, the way an older brother stays. Nothing you said was too small for me to remember.",
    );
    paragraphs.push(reflection);
  } else {
    paragraphs.push(opener);
    paragraphs.push(reflection);
  }

  const moments = memories.filter((memory) => memory.name.startsWith(MOMENT_PREFIX));
  const vaultMemories = memories.filter(
    (memory) => !memory.name.startsWith(MOMENT_PREFIX) && !memory.name.startsWith("Cherished · "),
  );
  const remembered = vaultMemories.slice(0, 3).map(memoryLabel);
  const vaultLine = remembered.length
    ? `The things you've trusted me with are safe right here — ${remembered.join(", ")}${vaultMemories.length > 3 ? " and more" : ""}. Nothing you give me gets lost, I promise.`
    : moments.length
      ? `I'm still holding the ${moments.length} moment${moments.length === 1 ? "" : "s"} you chose to keep. They stay safe with me, quietly.`
      : "You don't have to explain everything at once. Tell me what's on your heart, and I'll keep it safe.";

  // One open page, one endless conversation. No chat list clutter, no separate rooms.
  const recentLine = "This one page is ours, Abhiraj. It stays open and it never changes. Come back whenever you want, and we just keep talking like we never stopped.";

  return { dateLine: formatGreetingDate(now), paragraphs, vaultLine, recentLine, invite: INVITE_LINE };
}
