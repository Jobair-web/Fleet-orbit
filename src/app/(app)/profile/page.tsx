"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { KeyRound, LogOut, Star } from "lucide-react";
import { authClient, signOut } from "@/lib/auth-client";
import type { MeUser } from "@/lib/types";
import { ErrorState, Field, LoadingCards, PageHeader, StatusBadge, useFetch } from "@/components/ui";
import { fmtDate } from "@/lib/utils";

interface MeData {
  user: MeUser;
  driverProfile: { id: string; status: string; licenseExpiry: string; rating: number } | null;
}

export default function ProfilePage() {
  const router = useRouter();
  const { data, error, loading, reload } = useFetch<MeData>("/api/me");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data) {
      setName(data.user.name);
      setPhone(data.user.phone ?? "");
    }
  }, [data]);

  if (loading && !data) return (<><PageHeader title="Profile" /><LoadingCards count={2} /></>);
  if (error && !data) return (<><PageHeader title="Profile" /><ErrorState message={error} onRetry={reload} /></>);
  if (!data) return null;
  const { user, driverProfile } = data;

  const saveProfile = async () => {
    setBusy(true);
    try {
      const { error: err } = await authClient.updateUser({ name, phone } as Parameters<typeof authClient.updateUser>[0]);
      if (err) throw new Error(err.message ?? "Could not update profile");
      toast.success("Profile updated");
      reload();
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update profile");
    } finally {
      setBusy(false);
    }
  };

  const changePassword = async () => {
    if (newPassword.length < 8) return toast.error("New password must be at least 8 characters.");
    setBusy(true);
    try {
      const { error: err } = await authClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: true,
      });
      if (err) throw new Error(err.message ?? "Password change failed — check your current password.");
      toast.success("Password changed. Other sessions were signed out.");
      setCurrentPassword("");
      setNewPassword("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Password change failed", { duration: 7000 });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Profile" subtitle="Your account, role and security settings." />
      <section className="card p-6">
        <div className="flex items-center gap-4">
          <span className="flex h-16 w-16 items-center justify-center rounded-3xl bg-graphite-950 text-2xl font-extrabold text-white dark:bg-white dark:text-graphite-950">
            {user.name.split(" ").map((p) => p[0]).slice(0, 2).join("")}
          </span>
          <div>
            <h2 className="text-xl font-extrabold">{user.name}</h2>
            <p className="text-sm text-graphite-500">{user.email}</p>
            <div className="mt-1.5 flex gap-2">
              <span className="badge bg-signal-100 text-signal-700 dark:bg-signal-500/15 dark:text-signal-300">
                {user.role.replaceAll("_", " ")}
              </span>
              <span className="badge bg-graphite-200 text-graphite-600 dark:bg-graphite-800 dark:text-graphite-300">
                Joined {fmtDate(user.createdAt)}
              </span>
            </div>
          </div>
        </div>

        {driverProfile && (
          <div className="mt-5 flex flex-wrap items-center gap-3 rounded-2xl bg-graphite-100 p-4 text-sm dark:bg-graphite-800">
            <StatusBadge status={driverProfile.status} />
            <span className="inline-flex items-center gap-1 font-bold">
              <Star className="h-4 w-4 fill-amber-400 text-amber-400" /> {driverProfile.rating.toFixed(1)}
            </span>
            <span>License expires {fmtDate(driverProfile.licenseExpiry)}</span>
          </div>
        )}

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <Field label="Full name">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Phone">
            <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="01XXXXXXXXX" />
          </Field>
          <Field label="Email (login, cannot change here)">
            <input className="input" value={user.email} disabled />
          </Field>
          <Field label="Role (set by admin)">
            <input className="input" value={user.role.replaceAll("_", " ")} disabled />
          </Field>
        </div>
        <div className="mt-5 flex justify-end">
          <button className="btn-primary" disabled={busy} onClick={() => void saveProfile()}>
            {busy ? "Saving…" : "Save profile"}
          </button>
        </div>
      </section>

      <section className="card mt-4 p-6">
        <h2 className="mb-4 flex items-center gap-2 font-extrabold">
          <KeyRound className="h-5 w-5 text-signal-500" /> Change password
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Current password">
            <input className="input" type="password" autoComplete="current-password"
              value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
          </Field>
          <Field label="New password (min 8)">
            <input className="input" type="password" autoComplete="new-password"
              value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          </Field>
        </div>
        <div className="mt-5 flex flex-wrap justify-between gap-2">
          <button
            className="btn-ghost text-red-600"
            onClick={async () => {
              await signOut();
              router.push("/login");
              router.refresh();
            }}
          >
            <LogOut className="h-4 w-4" /> Sign out
          </button>
          <button className="btn-dark" disabled={busy || !currentPassword || !newPassword} onClick={() => void changePassword()}>
            Change password
          </button>
        </div>
      </section>
    </div>
  );
}
