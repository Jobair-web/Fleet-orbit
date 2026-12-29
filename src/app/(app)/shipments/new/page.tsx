"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import type { MeUser } from "@/lib/types";
import ShipmentForm from "@/components/ShipmentForm";
import { ErrorState, LoadingCards, PageHeader, useFetch } from "@/components/ui";

export default function NewShipmentPage() {
  const router = useRouter();
  const { data, error, loading, reload } = useFetch<{ user: MeUser }>("/api/me");
  const role = data?.user.role;
  useEffect(() => {
    if (role && !["ADMIN", "DISPATCHER", "CUSTOMER"].includes(role)) router.replace("/forbidden");
  }, [role, router]);

  if (loading) return (<><PageHeader title="New shipment" /><LoadingCards count={2} /></>);
  if (error || !data) return <ErrorState message={error ?? "Could not load your account"} onRetry={reload} />;
  return (
    <>
      <PageHeader
        breadcrumb="Shipments / New"
        title={role === "CUSTOMER" ? "Request a delivery" : "Create shipment"}
        subtitle={
          role === "CUSTOMER"
            ? "Tell us what, from where, to where. Dispatch confirms and assigns a vehicle that can carry it."
            : "Dispatcher-created shipments start Confirmed. Weight is capacity-checked at assignment."
        }
      />
      <ShipmentForm role={data.user.role} />
    </>
  );
}
