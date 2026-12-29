"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { signUp } from "@/lib/auth-client";
import { registerSchema } from "@/lib/validation";
import { Logo, ThemeToggle } from "@/components/Logo";
import { AuthDivider, GoogleButton } from "@/components/GoogleButton";
import { Field } from "@/components/ui";
import type { z } from "zod";

type RegisterValues = z.infer<typeof registerSchema>;

export default function RegisterPage() {
  const router = useRouter();
  const form = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: "", email: "", phone: "", password: "" },
  });
  const { register, handleSubmit, formState } = form;

  const onSubmit = async (values: RegisterValues) => {
    // Self-registration always creates a CUSTOMER — the role field is not
    // accepted from the client (BetterAuth additional field input:false).
    const { error } = await signUp.email({
      name: values.name,
      email: values.email.trim(),
      password: values.password,
      phone: values.phone || undefined,
    } as Parameters<typeof signUp.email>[0]);
    if (error) {
      toast.error(error.message ?? "Registration failed", { duration: 7000 });
      return;
    }
    toast.success("Account created — welcome to Fleet Orbit");
    router.push("/dashboard");
    router.refresh();
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
      <div className="card p-6 sm:p-8">
        <div className="mb-6 flex items-center justify-between">
          <Logo />
          <ThemeToggle />
        </div>
        <h1 className="text-xl font-extrabold">Create a customer account</h1>
        <p className="mt-1 text-sm text-graphite-500">
          Send delivery requests, track shipments live and see proof of delivery.
          Staff accounts (dispatcher, fleet manager, driver) are created by an admin.
        </p>
        <div className="mt-6 space-y-4">
          <GoogleButton callbackURL="/dashboard" />
          <p className="text-center text-xs text-graphite-500">
            Signing up with Google also creates a customer account.
          </p>
          <AuthDivider label="or register with email" />
        </div>
        <form onSubmit={handleSubmit(onSubmit)} className="mt-4 space-y-4">
          <Field label="Full name" error={formState.errors.name?.message}>
            <input className="input" autoComplete="name" {...register("name")} />
          </Field>
          <Field label="Email" error={formState.errors.email?.message}>
            <input className="input" type="email" autoComplete="email" {...register("email")} />
          </Field>
          <Field label="Phone (WhatsApp)" error={formState.errors.phone?.message}>
            <input className="input" placeholder="01XXXXXXXXX" autoComplete="tel" {...register("phone")} />
          </Field>
          <Field label="Password (min 8 characters)" error={formState.errors.password?.message}>
            <input className="input" type="password" autoComplete="new-password" {...register("password")} />
          </Field>
          <button className="btn-primary w-full py-3" disabled={formState.isSubmitting}>
            {formState.isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
            Create account
          </button>
        </form>
        <p className="mt-4 text-center text-sm text-graphite-500">
          Already have an account?{" "}
          <Link href="/login" className="font-semibold text-signal-600 hover:underline">Sign in</Link>
        </p>
      </div>
    </div>
  );
}
