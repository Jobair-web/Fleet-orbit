import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { Logo } from "@/components/Logo";

export default function ForbiddenPage() {
  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-4 text-center">
      <Logo />
      <ShieldAlert className="mt-10 h-14 w-14 text-red-500" />
      <h1 className="mt-4 text-2xl font-extrabold">403 — Not allowed for your role</h1>
      <p className="mt-2 text-sm text-graphite-500">
        Your account does not have permission to open this page. Role checks run on the server for
        every page and API, so this is not just a hidden menu. If you think this is wrong, ask an
        admin to check your role.
      </p>
      <div className="mt-6 flex gap-2">
        <Link href="/dashboard" className="btn-primary">Go to my dashboard</Link>
        <Link href="/login" className="btn-ghost">Sign in as someone else</Link>
      </div>
    </div>
  );
}
