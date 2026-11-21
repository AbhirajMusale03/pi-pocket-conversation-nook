/**
 * The only place the app's service worker is registered.
 * Never registers in development, inside the Lovable editor/preview, or in an iframe —
 * and cleans up any stray registration there. Add ?sw=off to any URL to switch it off.
 */
const SW_URL = "/sw.js";
const PROJECT_ID = "21ea2ac8-6cfb-4ae9-88c0-721d0889abae";
const PREVIEW_LABEL = /^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/;
const LOVABLE_PREVIEW_DOMAINS = [".lovable.app", ".gpt-eng.com", ".gptengineer.run"];

function isRefusedHost(hostname: string): boolean {
  const firstLabel = hostname.split(".")[0] ?? "";
  if (LOVABLE_PREVIEW_DOMAINS.some((d) => hostname.endsWith(d))) {
    if (PREVIEW_LABEL.test(firstLabel)) return true;
    if (firstLabel === `project--${PROJECT_ID}-dev`) return true;
  }
  const domainMatch = (base: string) => hostname === base || hostname.endsWith(`.${base}`);
  return (
    domainMatch("lovableproject.com") ||
    domainMatch("lovableproject-dev.com") ||
    domainMatch("beta.lovable.dev")
  );
}

function inIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

async function unregisterAppWorkers() {
  const regs = await navigator.serviceWorker.getRegistrations();
  await Promise.all(
    regs
      .filter((r) => {
        const url = r.active?.scriptURL ?? r.waiting?.scriptURL ?? r.installing?.scriptURL ?? "";
        return url.endsWith(SW_URL);
      })
      .map((r) => r.unregister()),
  );
}

export function registerPiServiceWorker() {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  const hostname = window.location.hostname.toLowerCase();
  const swOff = new URLSearchParams(window.location.search).get("sw") === "off";

  const refused = !import.meta.env.PROD || inIframe() || isRefusedHost(hostname) || swOff;
  if (refused) {
    void unregisterAppWorkers().catch(() => {});
    return;
  }

  window.addEventListener("load", () => {
    void navigator.serviceWorker.register(SW_URL, { scope: "/" }).catch((err) => {
      console.warn("[pi] service worker registration failed", err);
    });
  });
  if (document.readyState === "complete") {
    void navigator.serviceWorker.register(SW_URL, { scope: "/" }).catch(() => {});
  }
}
