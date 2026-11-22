/** Tracks whether Pi can be installed as a phone app, and opens the install prompt. */
import { useSyncExternalStore } from "react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export type InstallState = {
  canPrompt: boolean;
  installed: boolean;
  platform: "android" | "ios" | "other";
};

const SERVER_STATE: InstallState = { canPrompt: false, installed: false, platform: "other" };
let state: InstallState = SERVER_STATE;
let deferred: InstallPromptEvent | null = null;
let started = false;
const subs = new Set<() => void>();

function set(patch: Partial<InstallState>) {
  state = { ...state, ...patch };
  subs.forEach((s) => s());
}

function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function startInstallCapture() {
  if (started || typeof window === "undefined") return;
  started = true;
  const ua = navigator.userAgent;
  set({
    installed: isStandalone(),
    platform: /android/i.test(ua) ? "android" : /iphone|ipad|ipod/i.test(ua) ? "ios" : "other",
  });
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    set({ canPrompt: true });
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    set({ canPrompt: false, installed: true });
  });
}

export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false;
  await deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null;
  set({ canPrompt: false, installed: outcome === "accepted" || state.installed });
  return outcome === "accepted";
}

export function useInstall(): InstallState {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => state,
    () => SERVER_STATE,
  );
}
