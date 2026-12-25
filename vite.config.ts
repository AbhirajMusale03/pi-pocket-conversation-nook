// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// Never set ssr.external or resolve.external: the Worker has no runtime module resolution, so
// the build fails. Never add compression (compressPublicAssets, vite-plugin-compression):
// hosting already compresses at the edge.
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  vite: {
    // Accept every preview/proxy hostname so sandboxed previews never show "Blocked request".
    server: { allowedHosts: true },
    // Syntax-highlighting language packs (shiki) are large by design.
    build: { chunkSizeWarningLimit: 2000 },
    preview: { allowedHosts: true },
    plugins: [
      // Generates /sw.js only. The manifest is the static public/manifest.webmanifest, and
      // registration happens solely in src/lib/pwa-register.ts (never in dev or preview).
      VitePWA({
        strategies: "generateSW",
        filename: "sw.js",
        registerType: "autoUpdate",
        injectRegister: null,
        manifest: false,
        devOptions: { enabled: false },
        workbox: {
          // Bump this cache version so installed app updates drop old cached assets and pages.
          cacheId: "pi-cosmos-v4",
          // Server-rendered app: no index.html shell to fall back to.
          navigateFallback: null,
          // API routes must never be answered with the offline navigation HTML shell.
          navigateFallbackDenylist: [/^\/api\//],
          // Public files are served by the host, not emitted into dist, so do not precache a
          // missing glob (runtime caching below handles pages, assets and fonts).
          globPatterns: [],
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          runtimeCaching: [
            {
              // API routes always reach the live serverless function; never cache or return HTML.
              urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith("/api/"),
              handler: "NetworkOnly",
            },
            {
              // Pages: always try the network first so updates show immediately.
              urlPattern: ({ request, url }) =>
                request.mode === "navigate" &&
                !url.pathname.startsWith("/~oauth") &&
                !url.pathname.startsWith("/api/"),
              handler: "NetworkFirst",
              options: {
                cacheName: "pi-pages-v4",
                networkTimeoutSeconds: 4,
              },
            },
            {
              // Hashed build assets never change.
              urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith("/assets/"),
              handler: "CacheFirst",
              options: { cacheName: "pi-assets-v4", expiration: { maxEntries: 200 } },
            },
            {
              urlPattern: ({ url }) =>
                url.origin === "https://fonts.googleapis.com" || url.origin === "https://fonts.gstatic.com",
              handler: "StaleWhileRevalidate",
              options: { cacheName: "pi-fonts-v4", expiration: { maxEntries: 20 } },
            },
          ],
        },
      }),
    ],
  },
});
