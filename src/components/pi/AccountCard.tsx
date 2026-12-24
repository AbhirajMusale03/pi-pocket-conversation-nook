import { Cloud, CloudOff, LogOut, RefreshCw } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { syncNow, useAccount } from "@/lib/pi/cloud-sync";

function isEmbedded() {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function GoogleLogo() {
  return (
    <svg aria-hidden="true" className="size-[18px] shrink-0" viewBox="0 0 24 24">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
    </svg>
  );
}

export function AccountCard() {
  const account = useAccount();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);

  const google = async () => {
    setBusy(true);
    try {
      // Check the provider first so a project without a Google OAuth secret never
      // sends Abhiraj to a broken "missing OAuth secret" page.
      const supabaseUrl = String(import.meta.env["VITE_SUPABASE_URL"] ?? "");
      const checkUrl = `/api/auth/google?supabase=${encodeURIComponent(supabaseUrl)}&redirectTo=${encodeURIComponent(`${window.location.origin}/`)}`;
      const check = await fetch(checkUrl)
        .then((response) => response.json() as Promise<{ available?: boolean; reason?: string }>)
        .catch(() => null);
      if (check && !check.available) {
        toast(check.reason || "Google sign-in is not set up yet. Use Email & Password below 🤍");
        return;
      }
      // Use Supabase's Google provider everywhere. Google refuses to render inside
      // iframes, so an embedded preview opens sign-in in a new tab instead.
      const embedded = isEmbedded();
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/`,
          skipBrowserRedirect: embedded,
          queryParams: { prompt: "select_account" },
        },
      });
      if (error) throw error;
      if (embedded && data.url) {
        window.open(data.url, "_blank", "noopener");
        toast("Finish signing in with Google in the new tab, then open Pi there 🤍");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Google sign-in couldn't finish. Use Email & Password below 🤍");
    } finally {
      setBusy(false);
    }
  };

  const emailAuth = async (event: FormEvent) => {
    event.preventDefault();
    if (password.length < 6) {
      toast.error("Use at least 6 characters for your password.");
      return;
    }
    setBusy(true);
    try {
      if (creating) {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        if (!data.session) {
          toast.success("Check your email to confirm your account, then come back to Pi 🤍");
        } else {
          toast.success("Your private backup is ready 🤍");
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        toast.success("Welcome back. Your memories are syncing 🤍");
      }
      setPassword("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Email sign-in couldn't finish.");
    } finally {
      setBusy(false);
    }
  };

  if (!account.ready) {
    return <p className="text-sm text-muted-foreground">Preparing your private backup…</p>;
  }

  if (account.userId) {
    return (
      <div className="space-y-3">
        <div className="flex items-start gap-3 rounded-xl bg-surface p-3">
          <Cloud className="mt-0.5 size-5 shrink-0 text-forest-soft" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{account.email || "Signed in"}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {account.syncing
                ? "Backing up your chats and memories…"
                : account.lastSync
                  ? `Last backup ${new Date(account.lastSync).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                  : "Private backup is connected"}
            </p>
          </div>
        </div>
        {account.error && <p className="text-xs text-destructive">{account.error}</p>}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" className="rounded-xl" disabled={account.syncing} onClick={() => void syncNow()}>
            <RefreshCw className={account.syncing ? "animate-spin" : ""} /> Sync now
          </Button>
          <Button
            variant="quiet"
            className="rounded-xl"
            onClick={() => {
              void supabase.auth.signOut().then(({ error }) => {
                if (error) toast.error(error.message);
                else toast("Signed out. This device's chats are still here.");
              });
            }}
          >
            <LogOut /> Sign out
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Optional: sign in to back up chats, memories, files and settings privately across your devices. Pi works without an account.
      </p>
      {account.error && <p className="text-xs text-destructive">{account.error}</p>}
      <button
        type="button"
        disabled={busy}
        onClick={() => void google()}
        className="flex h-11 w-full items-center justify-center rounded-xl border px-3 text-sm font-medium disabled:opacity-50"
        style={{ backgroundColor: "#FFFFFF", borderColor: "#747775", color: "#1F1F1F" }}
      >
        <GoogleLogo />
        <span className="ml-2.5">Continue with Google</span>
      </button>
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span className="h-px flex-1 bg-border" /> or use email <span className="h-px flex-1 bg-border" />
      </div>
      <form className="space-y-2" onSubmit={(event) => void emailAuth(event)}>
        <Input
          type="email"
          required
          autoComplete="email"
          placeholder="Your email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className="rounded-xl bg-background"
        />
        <Input
          type="password"
          required
          minLength={6}
          autoComplete={creating ? "new-password" : "current-password"}
          placeholder="Password (6+ characters)"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="rounded-xl bg-background"
        />
        <Button type="submit" className="w-full rounded-xl" disabled={busy}>
          <CloudOff /> {creating ? "Create private account" : "Sign in with email"}
        </Button>
      </form>
      <Button variant="link" className="h-auto w-full px-0 text-xs" onClick={() => setCreating((value) => !value)}>
        {creating ? "Already have an account? Sign in" : "New here? Create an account"}
      </Button>
    </div>
  );
}
