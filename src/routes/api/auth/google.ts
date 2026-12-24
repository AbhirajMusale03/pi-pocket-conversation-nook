import { createFileRoute } from "@tanstack/react-router";

/** Supabase answers these when the Google provider has no client secret or is off. */
const NOT_CONFIGURED =
  /missing oauth secret|missing oauth client id|provider is not enabled|unsupported provider/i;

type GoogleCheck = { available: boolean; reason?: string };

function allowedSupabaseHost(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      (url.hostname.endsWith(".supabase.co") || url.hostname.endsWith(".lovable.cloud"))
    );
  } catch {
    return false;
  }
}

/**
 * Checks Google sign-in before the browser redirects, so a project without a
 * Google OAuth secret shows a calm message instead of a broken redirect page.
 */
export const Route = createFileRoute("/api/auth/google")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const supabaseUrl = (url.searchParams.get("supabase") ?? "").replace(/\/+$/, "");
        if (!allowedSupabaseHost(supabaseUrl)) {
          return Response.json({
            available: false,
            reason: "Google sign-in is not set up yet. Use Email & Password below 🤍",
          } satisfies GoogleCheck);
        }
        const redirectTo = url.searchParams.get("redirectTo") || `${url.origin}/`;
        const authorize = new URL(`${supabaseUrl}/auth/v1/authorize`);
        authorize.searchParams.set("provider", "google");
        authorize.searchParams.set("redirect_to", redirectTo);
        try {
          const probe = await fetch(authorize, { redirect: "manual" });
          // A redirect means Supabase accepted the provider and sent us to Google.
          if (probe.status >= 300 && probe.status < 400) {
            return Response.json({ available: true } satisfies GoogleCheck);
          }
          const body = await probe.text().catch(() => "");
          if (NOT_CONFIGURED.test(body)) {
            return Response.json({
              available: false,
              reason: "Google sign-in is not set up yet. Use Email & Password below 🤍",
            } satisfies GoogleCheck);
          }
          return Response.json({ available: probe.status < 500 } satisfies GoogleCheck);
        } catch {
          // If the check itself cannot reach Supabase, let the normal sign-in try.
          return Response.json({ available: true } satisfies GoogleCheck);
        }
      },
    },
  },
});
