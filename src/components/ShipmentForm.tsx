"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { MapPin, Navigation } from "lucide-react";
import { shipmentCreateSchema, type ShipmentCreateInput } from "@/lib/validation";
import type { z } from "zod";
import type { Role, ShipmentDTO } from "@/lib/types";
import { api, patchJson, postJson } from "./api";
import { Field, useFetch } from "./ui";

const FleetMap = dynamic(() => import("./Map"), { ssr: false });

const DHAKA = { lat: 23.8103, lng: 90.4125 };
const CHATTOGRAM = { lat: 22.3569, lng: 91.7832 };

function toLocalInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function ShipmentForm({
  role,
  existing,
}: {
  role: Role;
  existing?: ShipmentDTO;
}) {
  const router = useRouter();
  const [pinTarget, setPinTarget] = useState<"pickup" | "dropoff">("pickup");
  const customersQ = useFetch<{ items: { id: string; name: string; email: string; phone: string | null }[] }>(
    role !== "CUSTOMER" && !existing ? "/api/customers" : null,
  );

  const form = useForm<z.input<typeof shipmentCreateSchema>, unknown, ShipmentCreateInput>({
    resolver: zodResolver(shipmentCreateSchema),
    defaultValues: existing
      ? {
          pickupAddress: existing.pickupAddress,
          pickupLat: existing.pickupLat,
          pickupLng: existing.pickupLng,
          pickupContactName: existing.pickupContactName,
          pickupContactPhone: existing.pickupContactPhone,
          dropoffAddress: existing.dropoffAddress,
          dropoffLat: existing.dropoffLat,
          dropoffLng: existing.dropoffLng,
          dropoffContactName: existing.dropoffContactName,
          dropoffContactPhone: existing.dropoffContactPhone,
          description: existing.description,
          weightKg: existing.weightKg,
          volumeM3: existing.volumeM3 ?? undefined,
          priority: existing.priority,
          scheduledPickupAt: new Date(existing.scheduledPickupAt),
          expectedDeliveryAt: existing.expectedDeliveryAt ? new Date(existing.expectedDeliveryAt) : undefined,
          notes: existing.notes ?? undefined,
        }
      : {
          pickupAddress: "",
          pickupLat: CHATTOGRAM.lat,
          pickupLng: CHATTOGRAM.lng,
          pickupContactName: "",
          pickupContactPhone: "",
          dropoffAddress: "",
          dropoffLat: DHAKA.lat,
          dropoffLng: DHAKA.lng,
          dropoffContactName: "",
          dropoffContactPhone: "",
          description: "",
          weightKg: 100,
          priority: "NORMAL",
          scheduledPickupAt: new Date(Date.now() + 2 * 3600000),
          expectedDeliveryAt: new Date(Date.now() + 26 * 3600000),
        },
  });
  const { register, handleSubmit, setValue, watch, formState } = form;
  const errors = formState.errors;
  const pickupLat = watch("pickupLat");
  const pickupLng = watch("pickupLng");
  const dropoffLat = watch("dropoffLat");
  const dropoffLng = watch("dropoffLng");

  const onSubmit = async (values: ShipmentCreateInput) => {
    try {
      const payload = {
        ...values,
        volumeM3: values.volumeM3 ? Number(values.volumeM3) : undefined,
        scheduledPickupAt: new Date(values.scheduledPickupAt).toISOString(),
        expectedDeliveryAt: values.expectedDeliveryAt
          ? new Date(values.expectedDeliveryAt).toISOString()
          : undefined,
      };
      if (existing) {
        await patchJson(`/api/shipments/${existing.id}`, payload);
        toast.success(`Shipment ${existing.trackingCode} updated`);
        router.push(`/shipments/${existing.id}`);
      } else {
        const res = await postJson<{ shipment: ShipmentDTO }>("/api/shipments", payload);
        toast.success(
          role === "CUSTOMER"
            ? `Request ${res.shipment.trackingCode} sent — dispatch will confirm it.`
            : `Shipment ${res.shipment.trackingCode} created (Confirmed). Assign a driver + vehicle next.`,
          { duration: 6000 },
        );
        router.push(`/shipments/${res.shipment.id}`);
      }
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save shipment", { duration: 8000 });
    }
  };

  const fillMyLocation = (target: "pickup" | "dropoff") => {
    if (!navigator.geolocation) return toast.error("Geolocation is not available in this browser.");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setValue(target === "pickup" ? "pickupLat" : "dropoffLat", Math.round(pos.coords.latitude * 1e6) / 1e6);
        setValue(target === "pickup" ? "pickupLng" : "dropoffLng", Math.round(pos.coords.longitude * 1e6) / 1e6);
        toast.success(`${target === "pickup" ? "Pickup" : "Drop-off"} pin set to your location`);
      },
      () => toast.error("Could not read your location. Click the map to drop the pin instead."),
    );
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="grid gap-6 xl:grid-cols-[1fr_420px]">
      <div className="card space-y-6 p-5 sm:p-6">
        {role !== "CUSTOMER" && !existing && (
          <Field label="Customer" error={errors.customerId?.message}>
            <select className="input" {...register("customerId")} defaultValue="">
              <option value="" disabled>Select the customer…</option>
              {(customersQ.data?.items ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} — {c.email}{c.phone ? ` · ${c.phone}` : ""}
                </option>
              ))}
            </select>
          </Field>
        )}

        <section>
          <h2 className="mb-3 flex items-center gap-2 font-extrabold">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">P</span>
            Pickup
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Pickup address" error={errors.pickupAddress?.message} className="sm:col-span-2">
              <input className="input" placeholder="e.g. Kalurghat Industrial Area, Chattogram" {...register("pickupAddress")} />
            </Field>
            <Field label="Contact name" error={errors.pickupContactName?.message}>
              <input className="input" {...register("pickupContactName")} />
            </Field>
            <Field label="Contact phone" error={errors.pickupContactPhone?.message}>
              <input className="input" placeholder="01XXXXXXXXX" {...register("pickupContactPhone")} />
            </Field>
            <Field label="Latitude" error={errors.pickupLat?.message}>
              <input className="input" type="number" step="any" {...register("pickupLat", { valueAsNumber: true })} />
            </Field>
            <Field label="Longitude" error={errors.pickupLng?.message}>
              <input className="input" type="number" step="any" {...register("pickupLng", { valueAsNumber: true })} />
            </Field>
          </div>
          <button type="button" className="btn-ghost btn-sm mt-3" onClick={() => { setPinTarget("pickup"); }}>
            <MapPin className="h-3.5 w-3.5" /> Click map to set pickup pin
          </button>
          <button type="button" className="btn-ghost btn-sm ml-2 mt-3" onClick={() => fillMyLocation("pickup")}>
            <Navigation className="h-3.5 w-3.5" /> Use my location
          </button>
        </section>

        <section>
          <h2 className="mb-3 flex items-center gap-2 font-extrabold">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-600 text-xs font-bold text-white">D</span>
            Drop-off
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Drop-off address" error={errors.dropoffAddress?.message} className="sm:col-span-2">
              <input className="input" placeholder="e.g. Tejgaon Industrial Area, Dhaka" {...register("dropoffAddress")} />
            </Field>
            <Field label="Receiver name" error={errors.dropoffContactName?.message}>
              <input className="input" {...register("dropoffContactName")} />
            </Field>
            <Field label="Receiver phone" error={errors.dropoffContactPhone?.message}>
              <input className="input" placeholder="01XXXXXXXXX" {...register("dropoffContactPhone")} />
            </Field>
            <Field label="Latitude" error={errors.dropoffLat?.message}>
              <input className="input" type="number" step="any" {...register("dropoffLat", { valueAsNumber: true })} />
            </Field>
            <Field label="Longitude" error={errors.dropoffLng?.message}>
              <input className="input" type="number" step="any" {...register("dropoffLng", { valueAsNumber: true })} />
            </Field>
          </div>
          <button type="button" className="btn-ghost btn-sm mt-3" onClick={() => setPinTarget("dropoff")}>
            <MapPin className="h-3.5 w-3.5" /> Click map to set drop-off pin
          </button>
          <button type="button" className="btn-ghost btn-sm ml-2 mt-3" onClick={() => fillMyLocation("dropoff")}>
            <Navigation className="h-3.5 w-3.5" /> Use my location
          </button>
        </section>

        <section>
          <h2 className="mb-3 font-extrabold">Goods &amp; schedule</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Description" error={errors.description?.message} className="sm:col-span-2">
              <input className="input" placeholder="e.g. 40 cartons ceramic dinner sets" {...register("description")} />
            </Field>
            <Field label="Weight (kg) — capacity-checked" error={errors.weightKg?.message}>
              <input className="input" type="number" step="any" min="0" {...register("weightKg", { valueAsNumber: true })} />
            </Field>
            <Field label="Volume (m³, optional)" error={errors.volumeM3?.message}>
              <input className="input" type="number" step="any" min="0" {...register("volumeM3", { valueAsNumber: true })} />
            </Field>
            <Field label="Priority" error={errors.priority?.message}>
              <select className="input" {...register("priority")}>
                <option value="NORMAL">Normal</option>
                <option value="URGENT">Urgent</option>
              </select>
            </Field>
            <Field label="Notes (optional)" error={errors.notes?.message}>
              <input className="input" placeholder="Fragile, call before arrival…" {...register("notes")} />
            </Field>
            <Field label="Scheduled pickup" error={errors.scheduledPickupAt?.message}>
              <input
                className="input"
                type="datetime-local"
                defaultValue={toLocalInput(new Date(watch("scheduledPickupAt") as unknown as string))}
                onChange={(e) => setValue("scheduledPickupAt", new Date(e.target.value))}
              />
            </Field>
            <Field label="Expected delivery" error={errors.expectedDeliveryAt?.message}>
              <input
                className="input"
                type="datetime-local"
                defaultValue={
                  watch("expectedDeliveryAt")
                    ? toLocalInput(new Date(watch("expectedDeliveryAt") as unknown as string))
                    : ""
                }
                onChange={(e) =>
                  setValue("expectedDeliveryAt", e.target.value ? new Date(e.target.value) : undefined)
                }
              />
            </Field>
          </div>
        </section>

        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={() => router.back()}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={formState.isSubmitting}>
            {formState.isSubmitting
              ? "Saving…"
              : existing
                ? "Save changes"
                : role === "CUSTOMER"
                  ? "Send delivery request"
                  : "Create shipment"}
          </button>
        </div>
        {role === "CUSTOMER" && !existing && (
          <p className="text-xs text-graphite-500">
            Your request starts as <strong>Requested</strong>. A dispatcher confirms it, assigns a
            driver + vehicle that can carry the weight, and you get a tracking code + delivery PIN.
          </p>
        )}
      </div>

      <div className="card h-fit p-4">
        <p className="mb-1 font-extrabold">Map pin picker</p>
        <p className="mb-3 text-sm text-graphite-500">
          Clicking the map sets the <strong>{pinTarget === "pickup" ? "pickup (P)" : "drop-off (D)"}</strong> pin.
          Switch with the buttons under each section.
        </p>
        <FleetMap
          height={420}
          markers={[
            { lat: Number(pickupLat) || CHATTOGRAM.lat, lng: Number(pickupLng) || CHATTOGRAM.lng, label: "Pickup", kind: "pickup" },
            { lat: Number(dropoffLat) || DHAKA.lat, lng: Number(dropoffLng) || DHAKA.lng, label: "Drop-off", kind: "dropoff" },
          ]}
          route={[
            { lat: Number(pickupLat) || CHATTOGRAM.lat, lng: Number(pickupLng) || CHATTOGRAM.lng },
            { lat: Number(dropoffLat) || DHAKA.lat, lng: Number(dropoffLng) || DHAKA.lng },
          ]}
          onPick={(lat, lng) => {
            if (pinTarget === "pickup") {
              setValue("pickupLat", lat);
              setValue("pickupLng", lng);
            } else {
              setValue("dropoffLat", lat);
              setValue("dropoffLng", lng);
            }
            toast.success(`${pinTarget === "pickup" ? "Pickup" : "Drop-off"} pin: ${lat}, ${lng}`);
          }}
        />
        <p className="mt-2 text-xs text-graphite-400">OpenStreetMap · no API key needed</p>
      </div>
    </form>
  );
}

// Re-exported so pages can fetch a shipment for editing with the same helper.
export { api };
