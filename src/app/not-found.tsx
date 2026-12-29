import Link from "next/link";
import { Logo } from "@/components/Logo";

export default function NotFoundPage() {
  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-4 text-center">
      <Logo />
      <h1 className="mt-10 text-5xl font-extrabold">404</h1>
      <p className="mt-2 text-sm text-graphite-500">This page does not exist in Fleet Orbit.</p>
      <Link href="/" className="btn-primary mt-6">Back to home</Link>
    </div>
  );
}
