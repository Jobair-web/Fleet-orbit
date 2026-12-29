"use client";

import { use } from "react";
import type { MeUser, ShipmentDTO } from "@/lib/types";
import ShipmentForm from "@/components/ShipmentForm";
import { ErrorState, LoadingCards, PageHeader, useFetch } from "@/components/ui";

export default function EditShipmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const meQ = useFetch<{ user: MeUser }>("/api/me");
  const shipmentQ = useFetch<{ shipment: ShipmentDTO }>(`/api/shipments/${id}`);
  if (meQ.loading || shipmentQ.loading)
    return (<><PageHeader title="Edit shipment" /><LoadingCards count={2} /></>);
  if (shipmentQ.error || !shipmentQ.data || !meQ.data)
    return <ErrorState message={shipmentQ.error ?? "Shipment not found"} onRetry={shipmentQ.reload} />;
  const s = shipmentQ.data.shipment;
  return (
    <>
      <PageHeader
        breadcrumb={`Shipments / ${s.trackingCode} / Edit`}
        title={`Edit ${s.trackingCode}`}
        subtitle="Weight or volume changes on an assigned shipment re-run the vehicle capacity check on the server."
      />
      <ShipmentForm role={meQ.data.user.role} existing={s} />
    </>
  );
}
