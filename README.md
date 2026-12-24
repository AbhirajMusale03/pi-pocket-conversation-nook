# Pi, Your Personal Ai 🪷

Abhiraj's private, calm personal AI companion and protective older brother.

Pi runs as an installable PWA with a sacred golden ॐ and lotus theme, a deep Memory Vault, cloud backup, and a live AI stack (OpenRouter free models, OVHcloud AI Endpoints and the Kilo AI Gateway).

## Local development

```sh
npm i
npm run dev
```

## Build

```sh
npm run build
```

The build creates the service worker and copies `sw.js` and its Workbox file into the deploy output, so offline support works on Vercel and PWABuilder packages cleanly.

API keys stay in server environment variables or your own backend secrets. Never put a key in this file.
