/**
 * The only place the app's service worker is registered.
 * Never registers in development, inside the Lovable editor/preview, or in an iframe.
 */
const SW_URL = "/sw.js";
const PROJECT_ID = "21ea2ac8-6cfb-4ae9-88c0-721d0889abae";
const PREVIEW_LABEL = /^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/;
const LOVABLE_PREVIEW_DOMAINS = [".lovable.app", ".gpt-eng.com", ".gptengineer.run"];
let registrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let reloadOnControllerChange = false;

function isRefusedHost(hostname: string): boolean {
  const firstLabel = hostname.split(".")[0] ?? "";
  if (LOVABLE_PREVIEW_DOMAINS.some((domain) => hostname.endsWith(domain))) {
    if (PREVIEW_LABEL.test(firstLabel)) return true;
    if (firstLabel === `project--${PROJECT_ID}-dev`) return true;
  }
  const domainMatch = (base: string) => hostname === base || hostname.endsWith(`.${base}`);
  return domainMatch("lovableproject.com") || domainMatch("lovableproject-dev.com") || domainMatch("beta.lovable.dev");
}

function inIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function refusedContext(): boolean {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return true;
  const hostname = window.location.hostname.toLowerCase();
  return !import.meta.env.PROD || inIframe() || isRefusedHost(hostname) || new URLSearchParams(window.location.search).get("sw") === "off";
}

async function unregisterAppWorkers() {
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(
    registrations
      .filter((registration) => {
        const url = registration.active?.scriptURL ?? registration.waiting?.scriptURL ?? registration.installing?.scriptURL ?? "";
        return url.endsWith(SW_URL);
      })
      .map((registration) => registration.unregister()),
  );
}

async function register(): Promise<ServiceWorkerRegistration | null> {
  if (refusedContext()) {
    await unregisterAppWorkers().catch(() => {});
    return null;
  }
  if (!registrationPromise) {
    registrationPromise = navigator.serviceWorker.register(SW_URL, { scope: "/" }).then(async (registration) => {
      if (!reloadOnControllerChange) {
        reloadOnControllerChange = true;
        navigator.serviceWorker.addEventListener("controllerchange", () => window.location.reload(), { once: true });
      }
      // Cache the already-loaded page too; generated Workbox runtime caching only sees later navigations.
      if (registration.active) {
        const cacheName = `workbox-runtime-${registration.scope}`;
        const cache = await caches.open(cacheName).catch(() => null);
        if (cache && !(await cache.match(location.pathname))) await cache.add(location.pathname).catch(() => {});
      }
      return registration;
    }).catch((error) => {
      console.warn("[pi] service worker registration failed", error);
      registrationPromise = null;
      return null;
    });
  }
  return registrationPromise;
}

export function registerPiServiceWorker() {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  if (document.readyState === "complete") void register();
  else window.addEventListener("load", () => void register(), { once: true });
  if (refusedContext()) void unregisterAppWorkers().catch(() => {});
}

/** Manual update check for the installed, published app. */
export async function checkForAppUpdates(): Promise<string> {
  if (refusedContext()) return "Updates install automatically in the published app; this preview always uses the latest version.";
  const registration = await register();
  if (!registration) return "App updates become available after Pi is published and installed.";
  await registration.update();
  registration.waiting?.postMessage({ type: "SKIP_WAITING" });
  return registration.waiting
    ? "A fresh Pi update is ready and will open now ✨"
    : "Pi is up to date. New published versions install automatically without touching your chats 🤍";
}
