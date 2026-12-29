"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { KeyRound, Loader2, Truck } from "lucide-react";
import { signIn } from "@/lib/auth-client";
import { loginSchema } from "@/lib/validation";
import { DEMO_ACCOUNTS } from "@/lib/demo-accounts";
import { Logo, ThemeToggle } from "@/components/Logo";
import { AuthDivider, GoogleButton } from "@/components/GoogleButton";
import { Field } from "@/components/ui";

type LoginValues = { email: string; password: string };

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [busyRole, setBusyRole] = useState<string | null>(null);
  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });
  const { register, handleSubmit, setValue, formState } = form;

  // Only allow internal post-login destinations.
  const nextParam = params.get("next");
  const callbackURL =
    nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//")
      ? nextParam
      : "/dashboard";

  // BetterAuth sends failed Google sign-ins back here with ?error=…
  const authError = params.get("error");
  useEffect(() => {
    if (authError) {
      toast.error(
        "Google sign in did not complete. The account may be deactivated, or Google login is not configured yet — try email sign in.",
        { duration: 7000 },
      );
    }
  }, [authError]);

  const doSignIn = async (email: string, password: string) => {
    const { error } = await signIn.email({ email, password });
    if (error) {
      throw new Error(
        error.message?.toLowerCase().includes("invalid")
          ? "Invalid email or password. If this is a demo account, run the seed first (npm run db:seed)."
          : (error.message ?? "Sign in failed. The account may be deactivated."),
      );
    }
    toast.success("Welcome back to Fleet Orbit");
    router.push(callbackURL);
    router.refresh();
  };

  const onSubmit = async (values: LoginValues) => {
    try {
      await doSignIn(values.email.trim(), values.password);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Sign in failed", { duration: 7000 });
    }
  };

  const demoLogin = async (account: (typeof DEMO_ACCOUNTS)[number]) => {
    setValue("email", account.email);
    setValue("password", account.password);
    setBusyRole(account.role);
    try {
      await doSignIn(account.email, account.password);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Demo sign in failed", { duration: 7000 });
    } finally {
      setBusyRole(null);
    }
  };

  return (
    <div className="mx-auto grid min-h-screen max-w-6xl items-center gap-10 px-4 py-10 sm:px-6 lg:grid-cols-2">
      <div className="hidden lg:block">
        <Logo />
        <h1 className="mt-10 text-4xl font-extrabold leading-tight tracking-tight">
          The control room for your <span className="text-signal-500">fleet and deliveries.</span>
        </h1>
        <ul className="mt-6 space-y-3 text-graphite-500 dark:text-graphite-400">
          {[
            "Capacity-checked trip assignment — vehicles are never overloaded",
            "Live GPS map for dispatchers, tracking page for customers",
            "Signature, photo and PIN proof of delivery",
            "Maintenance, document expiry and driver license alerts",
          ].map((item) => (
            <li key={item} className="flex gap-2">
              <Truck className="mt-0.5 h-5 w-5 shrink-0 text-signal-500" /> {item}
            </li>
          ))}
        </ul>
      </div>

      <div className="card mx-auto w-full max-w-md p-6 sm:p-8">
        <div className="mb-6 flex items-center justify-between">
          <div className="lg:hidden"><Logo /></div>
          <h2 className="hidden text-xl font-extrabold lg:block">Sign in</h2>
          <ThemeToggle />
        </div>

        <div className="space-y-4">
          <GoogleButton callbackURL={callbackURL} />
          <AuthDivider label="or continue with email" />
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="mt-4 space-y-4">
          <Field label="Email" error={formState.errors.email?.message}>
            <input className="input" type="email" autoComplete="email" placeholder="you@company.com" {...register("email")} />
          </Field>
          <Field label="Password" error={formState.errors.password?.message}>
            <input className="input" type="password" autoComplete="current-password" placeholder="••••••••" {...register("password")} />
          </Field>
          <button className="btn-primary w-full py-3" disabled={formState.isSubmitting}>
            {formState.isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
            Sign in
          </button>
        </form>

        <p className="mt-4 text-center text-sm text-graphite-500">
          New customer?{" "}
          <Link href="/register" className="font-semibold text-signal-600 hover:underline">
            Create an account
          </Link>
        </p>

        <div className="mt-6 rounded-2xl border border-dashed border-graphite-300 p-4 dark:border-graphite-700">
          <p className="mb-1 flex items-center gap-2 text-sm font-extrabold">
            <KeyRound className="h-4 w-4 text-signal-500" /> Demo accounts — one-click sign in
          </p>
          <p className="mb-3 text-xs text-graphite-500">
            Created by the seed script for all 5 roles. Click a role to sign in instantly.
          </p>
          <div className="grid grid-cols-2 gap-2">
            {DEMO_ACCOUNTS.map((account) => (
              <button
                key={account.role}
                className="btn-ghost justify-start text-left"
                disabled={busyRole !== null}
                onClick={() => void demoLogin(account)}
              >
                {busyRole === account.role && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>
                  <span className="block font-bold">{account.label}</span>
                  <span className="block text-[11px] font-normal text-graphite-400">{account.email}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
