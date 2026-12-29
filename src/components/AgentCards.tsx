"use client";

/**
 * EJP-14 AI agent UI cards, in the existing graphite+orange design system.
 * AI text is always rendered as plain text (never HTML). Every result shows
 * its mode — Live AI (provider/model) or "AI unavailable — verified data" —
 * plus evidence chips and the generation time.
 */
import { useState } from "react";
import {
  AlertTriangle, CheckCircle2, ClipboardCheck, Loader2, PackageCheck,
  Sparkles, Truck, Wrench,
} from "lucide-react";
import type { ShipmentDTO } from "@/lib/types";
import { fmtDateTime, fmtKg } from "@/lib/utils";
import { CapacityBar } from "./ui";

export interface AgentResultDTO {
  summary: string;
  suggestions: { text: string; evidenceIds: string[] }[];
  evidence: { id: string; text: string }[];
  mode: "live" | "fallback";
  provider?: string;
  model?: string;
  generatedAt: string;
  fallbackReason?: string;
}

interface AgentEnvelopeDTO<T> {
  result: AgentResultDTO;
  data: T;
  quotaExceeded: boolean;
  error?: { code: string; message: string };
}

function useAgentRun<T>(url: string) {
  const [envelope, setEnvelope] = useState<AgentEnvelopeDTO<T> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (body: unknown) => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body ?? {}),
      });
      const data = (await res.json().catch(() => null)) as AgentEnvelopeDTO<T> | null;
      // 429 quota responses still carry the deterministic verified result.
      if (data && data.result) {
        setEnvelope(data);
        if (res.status === 429 && data.error) setError(data.error.message);
        return;
      }
      throw new Error(data?.error?.message ?? `Request failed (${res.status})`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Agent run failed. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return { envelope, busy, error, run };
}

function ModeBadge({ result }: { result: AgentResultDTO }) {
  if (result.mode === "live") {
    return (
      <span className="badge bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
        <Sparkles className="h-3 w-3" /> Live AI · {result.provider}
        {result.model ? ` · ${result.model}` : ""}
      </span>
    );
  }
  return (
    <span className="badge bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
      AI unavailable — verified data
    </span>
  );
}

function AgentResultView({ result }: { result: AgentResultDTO }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <ModeBadge result={result} />
        <span className="text-xs text-graphite-500">
          Generated {fmtDateTime(result.generatedAt)}
        </span>
      </div>
      <p className="text-sm leading-relaxed">{result.summary}</p>
      {result.suggestions.length > 0 && (
        <ul className="space-y-2">
          {result.suggestions.map((s, i) => (
            <li
              key={i}
              className="rounded-xl bg-graphite-100 p-3 text-sm dark:bg-graphite-800"
            >
              <p>{s.text}</p>
              <p className="mt-1.5 flex flex-wrap gap-1" aria-label="Evidence">
                {s.evidenceIds.map((id) => (
                  <span
                    key={id}
                    className="badge bg-white text-graphite-600 dark:bg-graphite-900 dark:text-graphite-300"
                  >
                    {id}
                  </span>
                ))}
              </p>
            </li>
          ))}
        </ul>
      )}
      {result.evidence.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-semibold text-signal-600">
            Evidence checked by the system ({result.evidence.length})
          </summary>
          <ul className="mt-2 space-y-1.5 text-graphite-600 dark:text-graphite-300">
            {result.evidence.map((e) => (
              <li key={e.id} className="flex gap-2">
                <span className="badge h-fit shrink-0 bg-graphite-200 text-graphite-700 dark:bg-graphite-800 dark:text-graphite-200">
                  {e.id}
                </span>
                <span>{e.text}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function AgentError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300" role="alert">
      <AlertTriangle className="h-4 w-4 shrink-0" />
      <span className="flex-1">{message}</span>
      <button className="btn-ghost btn-sm" onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}

// ------------------------------------------------- Core 1: dispatch fit

export interface FitCandidateDTO {
  vehicleId: string;
  plateNumber: string;
  type: string;
  make: string;
  model: string;
  mode: "new-trip" | "existing-trip";
  tripId: string | null;
  tripCode: string | null;
  driverId: string | null;
  driverName: string | null;
  maxLoadKg: number;
  currentLoadKg: number;
  remainingAfterKg: number;
  utilizationAfterPct: number;
  score: number;
  eligible: boolean;
  reasons: string[];
}

interface DispatchFitDataDTO {
  candidates: FitCandidateDTO[];
  availableDriverCount: number;
}

export function DispatchFitPanel({
  shipment,
  onPick,
}: {
  shipment: ShipmentDTO;
  onPick: (candidate: FitCandidateDTO) => void;
}) {
  const { envelope, busy, error, run } =
    useAgentRun<DispatchFitDataDTO>("/api/agents/dispatch-fit");
  const candidates = envelope?.data.candidates ?? [];
  const eligible = candidates.filter((c) => c.eligible);
  const excluded = candidates.filter((c) => !c.eligible);

  return (
    <section
      className="mb-4 rounded-2xl border border-signal-500/40 bg-signal-50 p-4 dark:bg-signal-500/5"
      aria-label="AI dispatch and load fit agent"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-extrabold">
          <Sparkles className="h-4 w-4 text-signal-500" /> Dispatch &amp; Load Fit Agent
        </h3>
        <button
          className="btn-primary btn-sm"
          disabled={busy}
          onClick={() => void run({ shipmentId: shipment.id })}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Truck className="h-4 w-4" />}
          {busy ? "Checking fleet…" : envelope ? "Run again" : "Find suitable vehicle"}
        </button>
      </div>
      <p className="mt-1 text-xs text-graphite-500 dark:text-graphite-400">
        Capacity and eligibility are computed by the system; AI only explains the
        ranking. Assignment still re-checks capacity on the server.
      </p>

      {busy && (
        <div className="mt-3 space-y-2" aria-busy="true" aria-label="Agent is checking vehicles">
          <div className="skeleton h-16" />
          <div className="skeleton h-16" />
        </div>
      )}
      {error && !busy && (
        <div className="mt-3">
          <AgentError message={error} onRetry={() => void run({ shipmentId: shipment.id })} />
        </div>
      )}

      {envelope && !busy && (
        <div className="mt-3 space-y-3">
          <AgentResultView result={envelope.result} />
          {eligible.length === 0 ? (
            <p className="rounded-xl bg-white p-3 text-sm dark:bg-graphite-900">
              No vehicle can carry {fmtKg(shipment.weightKg)} right now within capacity
              and eligibility rules.
            </p>
          ) : (
            <ol className="space-y-2">
              {eligible.map((c, i) => (
                <li
                  key={c.vehicleId}
                  className="rounded-xl border border-graphite-200 bg-white p-3 dark:border-graphite-700 dark:bg-graphite-900"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="flex items-center gap-2 font-bold">
                      <span className="badge bg-signal-100 text-signal-700 dark:bg-signal-500/15 dark:text-signal-300">
                        #{i + 1} · score {c.score}
                      </span>
                      {c.plateNumber}
                      <span className="text-xs font-medium text-graphite-500">
                        {c.type.replaceAll("_", " ")} · {c.make} {c.model}
                        {c.mode === "existing-trip"
                          ? ` · add to trip ${c.tripCode}`
                          : ` · new trip${c.driverName ? ` with ${c.driverName}` : ""}`}
                      </span>
                    </p>
                    <button className="btn-dark btn-sm" onClick={() => onPick(c)}>
                      <CheckCircle2 className="h-3.5 w-3.5" /> Use this vehicle
                    </button>
                  </div>
                  <div className="mt-2">
                    <CapacityBar
                      maxKg={c.maxLoadKg}
                      usedKg={c.currentLoadKg}
                      addingKg={shipment.weightKg}
                      plateNumber={c.plateNumber}
                    />
                  </div>
                </li>
              ))}
            </ol>
          )}
          {excluded.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer font-semibold text-graphite-500">
                Excluded vehicles ({excluded.length}) and why
              </summary>
              <ul className="mt-2 space-y-1.5 text-graphite-600 dark:text-graphite-300">
                {excluded.map((c) => (
                  <li key={c.vehicleId}>
                    <strong>{c.plateNumber}</strong> — {c.reasons.join(" ")}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------- Core 2: maintenance brief

interface FleetExceptionDTO {
  kind: string;
  severity: number;
  uiLabel: string;
  uiDetail: string;
}

interface MaintenanceBriefDataDTO {
  exceptions: FleetExceptionDTO[];
  counts: { total: number; urgent: number; overdue: number; documents: number; stale: number; missing: number };
}

export function MaintenanceBriefCard() {
  const { envelope, busy, error, run } =
    useAgentRun<MaintenanceBriefDataDTO>("/api/agents/maintenance-brief");
  const data = envelope?.data;

  return (
    <section className="card p-5" aria-label="AI maintenance and exception brief">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-extrabold">
          <ClipboardCheck className="h-5 w-5 text-signal-500" />
          Maintenance / Exception Brief
          <span className="badge bg-signal-100 text-signal-700 dark:bg-signal-500/15 dark:text-signal-300">
            AI agent
          </span>
        </h2>
        <button className="btn-primary btn-sm" disabled={busy} onClick={() => void run({})}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wrench className="h-4 w-4" />}
          {busy ? "Checking fleet…" : envelope ? "Generate again" : "Generate exception brief"}
        </button>
      </div>
      <p className="mt-1 text-sm text-graphite-500 dark:text-graphite-400">
        Overdue services, expiring documents, stale shipments and missing records —
        detected by the system, drafted into a follow-up checklist. Nothing is changed
        automatically.
      </p>

      {busy && (
        <div className="mt-4 space-y-2" aria-busy="true" aria-label="Agent is checking the fleet">
          <div className="skeleton h-14" />
          <div className="skeleton h-14" />
        </div>
      )}
      {error && !busy && (
        <div className="mt-4">
          <AgentError message={error} onRetry={() => void run({})} />
        </div>
      )}

      {envelope && data && !busy && (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap gap-2 text-xs font-semibold">
            <span className="badge bg-graphite-200 text-graphite-700 dark:bg-graphite-800 dark:text-graphite-200">
              {data.counts.total} exceptions
            </span>
            <span className="badge bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300">
              {data.counts.urgent} urgent
            </span>
            <span className="badge bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
              {data.counts.overdue} service due
            </span>
            <span className="badge bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
              {data.counts.documents} documents
            </span>
            <span className="badge bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300">
              {data.counts.stale} stale shipments
            </span>
            <span className="badge bg-graphite-200 text-graphite-700 dark:bg-graphite-800 dark:text-graphite-200">
              {data.counts.missing} missing info
            </span>
          </div>
          <AgentResultView result={envelope.result} />
          {data.exceptions.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-emerald-600">
              <CheckCircle2 className="h-4 w-4" /> No exceptions — services, documents
              and shipment updates are all current.
            </p>
          ) : (
            <ol className="space-y-2">
              {data.exceptions.map((e, i) => (
                <li
                  key={i}
                  className={`rounded-xl p-3 text-sm ${
                    e.severity === 3
                      ? "bg-red-50 dark:bg-red-500/10"
                      : e.severity === 2
                        ? "bg-amber-50 dark:bg-amber-500/10"
                        : "bg-graphite-100 dark:bg-graphite-800"
                  }`}
                >
                  <p className="font-bold">{e.uiLabel}</p>
                  <p className="text-graphite-600 dark:text-graphite-300">{e.uiDetail}</p>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------- Stretch: delivery brief

export function DeliveryBriefCard({ shipmentId }: { shipmentId: string }) {
  const { envelope, busy, error, run } =
    useAgentRun<{ shipment: { trackingCode: string; status: string } }>(
      "/api/agents/delivery-brief",
    );

  return (
    <section className="card p-5" aria-label="AI delivery brief">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-extrabold">
          <PackageCheck className="h-5 w-5 text-signal-500" />
          Delivery brief
          <span className="badge bg-signal-100 text-signal-700 dark:bg-signal-500/15 dark:text-signal-300">
            AI agent
          </span>
        </h2>
        <button
          className="btn-primary btn-sm"
          disabled={busy}
          onClick={() => void run({ shipmentId })}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {busy ? "Summarizing…" : envelope ? "Summarize again" : "Summarize my delivery"}
        </button>
      </div>
      <p className="mt-1 text-sm text-graphite-500 dark:text-graphite-400">
        A plain-language summary of the recorded status steps and proof of delivery.
        No arrival time is guessed.
      </p>
      {busy && <div className="skeleton mt-4 h-20" aria-busy="true" aria-label="Agent is summarizing" />}
      {error && !busy && (
        <div className="mt-4">
          <AgentError message={error} onRetry={() => void run({ shipmentId })} />
        </div>
      )}
      {envelope && !busy && (
        <div className="mt-4">
          <AgentResultView result={envelope.result} />
        </div>
      )}
    </section>
  );
}
