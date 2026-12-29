"use client";

import { useEffect, useRef } from "react";
import type * as Leaflet from "leaflet";

export interface MapMarker {
  lat: number;
  lng: number;
  label: string;
  kind?: "pickup" | "dropoff" | "vehicle" | "pin";
}

/**
 * Leaflet + OpenStreetMap map (no API key). Loaded dynamically so it never
 * runs during SSR. Supports route polyline, labelled markers, and a pin
 * picker mode (click to set coordinates).
 */
export default function FleetMap({
  markers = [],
  route = [],
  height = 360,
  onPick,
  fitToMarkers = true,
}: {
  markers?: MapMarker[];
  route?: { lat: number; lng: number }[];
  height?: number;
  onPick?: (lat: number, lng: number) => void;
  fitToMarkers?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const layerRef = useRef<Leaflet.LayerGroup | null>(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  const markersKey = JSON.stringify(markers);
  const routeKey = JSON.stringify(route);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !containerRef.current) return;
      if (!mapRef.current) {
        const map = L.map(containerRef.current, { scrollWheelZoom: true });
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
          maxZoom: 19,
        }).addTo(map);
        map.setView([22.3569, 91.7832], 11); // Chattogram
        map.on("click", (e: Leaflet.LeafletMouseEvent) => {
          onPickRef.current?.(
            Math.round(e.latlng.lat * 1e6) / 1e6,
            Math.round(e.latlng.lng * 1e6) / 1e6,
          );
        });
        layerRef.current = L.layerGroup().addTo(map);
        mapRef.current = map;
      }
      const map = mapRef.current;
      const layer = layerRef.current!;
      layer.clearLayers();
      const pts: [number, number][] = [];
      const parsedMarkers = JSON.parse(markersKey) as MapMarker[];
      const parsedRoute = JSON.parse(routeKey) as { lat: number; lng: number }[];

      if (parsedRoute.length > 1) {
        const line = parsedRoute.map((p) => [p.lat, p.lng] as [number, number]);
        L.polyline(line, { color: "#f95d16", weight: 4, opacity: 0.85 }).addTo(layer);
        pts.push(...line);
      }
      for (const m of parsedMarkers) {
        const icon = L.divIcon({
          className: "fo-marker",
          html: `<div class="fo-marker-dot ${m.kind ?? ""}">${m.kind === "pickup" ? "P" : m.kind === "dropoff" ? "D" : m.kind === "vehicle" ? "▸" : "•"}</div>`,
          iconSize: [30, 30],
          iconAnchor: [15, 15],
        });
        L.marker([m.lat, m.lng], { icon }).addTo(layer).bindPopup(m.label);
        pts.push([m.lat, m.lng]);
      }
      if (fitToMarkers && pts.length > 0) {
        map.fitBounds(L.latLngBounds(pts).pad(0.18));
      }
      setTimeout(() => map.invalidateSize(), 60);
    })();
    return () => {
      cancelled = true;
    };
  }, [markersKey, routeKey, fitToMarkers]);

  useEffect(
    () => () => {
      mapRef.current?.remove();
      mapRef.current = null;
    },
    [],
  );

  return (
    <div
      ref={containerRef}
      style={{ height }}
      className="w-full overflow-hidden rounded-2xl border border-graphite-200 dark:border-graphite-800"
      role="application"
      aria-label="Map"
    />
  );
}
