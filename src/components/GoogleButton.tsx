"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { signIn } from "@/lib/auth-client";

function GoogleIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.5 12.27c0-.85-.08-1.66-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.4 3.58v2.97h3.88c2.27-2.09 3.57-5.17 3.57-8.74z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.88-2.97c-1.08.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.07A11.99 11.99 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.29 14.32A7.2 7.2 0 0 1 4.91 12c0-.81.14-1.59.38-2.32V6.61H1.28a12 12 0 0 0 0 10.78l4.01-3.07z"
      />
      <path
        fill="#EA4335"
        d="M12 4.73c1.76 0 3.35.61 4.6 1.8l3.42-3.42A11.98 11.98 0 0 0 12 0 11.99 11.99 0 0 0 1.28 6.61l4.01 3.07C6.23 6.84 8.88 4.73 12 4.73z"
      />
    </svg>
  );
}

/**
 * "Continue with Google" — starts the BetterAuth social flow. On success
 * Google redirects back to /api/auth/callback/google and BetterAuth sends
 * the user to callbackURL (/dashboard resolves the role server-side, same
 * as email login). A brand-new Google user is created as CUSTOMER; see
 * src/lib/auth.ts. If GOOGLE_CLIENT_ID/SECRET are not configured yet the
 * server rejects the request and we explain that instead of breaking.
 */
export function GoogleButton({ callbackURL = "/dashboard" }: { callbackURL?: string }) {
  const [busy, setBusy] = useState(false);

  const onClick = async () => {
    setBusy(true);
    try {
      const { error } = await signIn.social({
        provider: "google",
        callbackURL,
        errorCallbackURL: "/login?error=google",
      });
      if (error) {
        throw new Error(
          error.message?.toLowerCase().includes("provider")
            ? "Google login is not configured yet. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env (see README), or sign in with email."
            : (error.message ?? "Google sign in failed. Please try email sign in."),
        );
      }
      // On success the browser is redirected to Google; keep the spinner.
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Google sign in failed", {
        duration: 7000,
      });
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      className="btn-ghost w-full py-3"
      disabled={busy}
      onClick={() => void onClick()}
    >
      {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <GoogleIcon />}
      Continue with Google
    </button>
  );
}

export function AuthDivider({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3" aria-hidden="true">
      <span className="h-px flex-1 bg-graphite-200 dark:bg-graphite-700" />
      <span className="text-xs font-semibold uppercase tracking-wide text-graphite-400">
        {label}
      </span>
      <span className="h-px flex-1 bg-graphite-200 dark:bg-graphite-700" />
    </div>
  );
}
