import { Orbit } from "lucide-react";
import { cn } from "@/lib/utils";

export function Logo({ dark = false, compact = false }: { dark?: boolean; compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-signal-500 text-white shadow-sm">
        <Orbit className="h-5 w-5" />
      </span>
      {!compact && (
        <span className={cn("text-lg font-extrabold tracking-tight", dark ? "text-white" : "")}>
          Fleet<span className="text-signal-500">Orbit</span>
        </span>
      )}
    </span>
  );
}

export function ThemeToggle() {
  return (
    <button
      className="btn-ghost btn-sm"
      aria-label="Toggle dark mode"
      onClick={() => {
        const root = document.documentElement;
        const next = root.classList.contains("dark") ? "light" : "dark";
        root.classList.toggle("dark", next === "dark");
        try {
          localStorage.setItem("fo-theme", next);
        } catch {
          /* private mode */
        }
      }}
    >
      ◐ Theme
    </button>
  );
}
