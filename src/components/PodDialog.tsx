"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { Camera, Eraser, MapPin } from "lucide-react";
import type { ShipmentDTO } from "@/lib/types";
import { postJson } from "./api";
import { Field, Modal } from "./ui";

/** Signature pad — draws on a canvas, exports PNG data URL. */
function SignaturePad({ onChange }: { onChange: (dataUrl: string | null) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [hasInk, setHasInk] = useState(false);

  const pos = (e: React.PointerEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvasRef.current!.width,
      y: ((e.clientY - rect.top) / rect.height) * canvasRef.current!.height,
    };
  };
  const start = (e: React.PointerEvent) => {
    drawing.current = true;
    const ctx = canvasRef.current!.getContext("2d")!;
    const p = pos(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  };
  const move = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const ctx = canvasRef.current!.getContext("2d")!;
    const p = pos(e);
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#171b22";
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    setHasInk(true);
  };
  const end = () => {
    drawing.current = false;
    if (hasInk) onChange(canvasRef.current!.toDataURL("image/png"));
  };
  const clear = () => {
    const canvas = canvasRef.current!;
    canvas.getContext("2d")!.clearRect(0, 0, canvas.width, canvas.height);
    setHasInk(false);
    onChange(null);
  };

  return (
    <div>
      <canvas
        ref={canvasRef}
        width={640}
        height={220}
        className="h-36 w-full touch-none rounded-2xl border-2 border-dashed border-graphite-300 bg-white dark:border-graphite-600"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerLeave={end}
        aria-label="Recipient signature pad"
      />
      <button type="button" className="btn-ghost btn-sm mt-2" onClick={clear}>
        <Eraser className="h-3.5 w-3.5" /> Clear signature
      </button>
    </div>
  );
}

/** Compress an image file to a JPEG data URL (fallback when Cloudinary is not configured). */
async function fileToCompressedDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.72);
}

async function uploadPhoto(file: File): Promise<string> {
  const cloud = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const preset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET;
  if (cloud && preset) {
    const form = new FormData();
    form.append("file", file);
    form.append("upload_preset", preset);
    const res = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, {
      method: "POST",
      body: form,
    });
    if (!res.ok) throw new Error("Cloudinary upload failed");
    const json = (await res.json()) as { secure_url: string };
    return json.secure_url;
  }
  // Demo fallback (documented in README): compressed data URL in the DB.
  return fileToCompressedDataUrl(file);
}

export default function PodDialog({
  shipment,
  open,
  onClose,
  onDone,
}: {
  shipment: ShipmentDTO | null;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [recipientName, setRecipientName] = useState("");
  const [signatureUrl, setSignatureUrl] = useState<string | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [note, setNote] = useState("");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [busy, setBusy] = useState(false);

  if (!shipment) return null;

  const captureGps = () => {
    if (!navigator.geolocation) return toast.error("Geolocation unavailable.");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setCoords({ lat: p.coords.latitude, lng: p.coords.longitude });
        toast.success("GPS stamp captured");
      },
      () => toast.error("Could not capture GPS. You can still submit without it."),
    );
  };

  const submit = async () => {
    if (!recipientName.trim()) return toast.error("Recipient name is required.");
    if (!signatureUrl && !photoUrl && !pin)
      return toast.error("Add at least one proof: signature, photo, or the receiver's 4-digit PIN.");
    setBusy(true);
    try {
      await postJson(`/api/shipments/${shipment.id}/pod`, {
        recipientName: recipientName.trim(),
        signatureUrl,
        photoUrl,
        pin: pin || undefined,
        note: note || undefined,
        lat: coords?.lat,
        lng: coords?.lng,
      });
      toast.success(`${shipment.trackingCode} delivered — proof saved.`);
      onDone();
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not submit proof of delivery", {
        duration: 8000,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={`Proof of delivery — ${shipment.trackingCode}`} wide>
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-4">
          <Field label="Recipient name *">
            <input
              className="input"
              value={recipientName}
              onChange={(e) => setRecipientName(e.target.value)}
              placeholder="Who received the goods?"
            />
          </Field>
          <Field label="Delivery PIN (receiver reads it from their tracking page)">
            <input
              className="input tracking-[0.5em]"
              inputMode="numeric"
              maxLength={4}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              placeholder="••••"
            />
          </Field>
          <Field label="Photo proof">
            <label className="btn-ghost w-full cursor-pointer">
              <Camera className="h-4 w-4" /> {photoUrl ? "Photo attached — tap to replace" : "Take / upload photo"}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    setPhotoUrl(await uploadPhoto(file));
                    toast.success("Photo attached");
                  } catch {
                    toast.error("Photo upload failed. Signature or PIN still works.");
                  }
                }}
              />
            </label>
            {photoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photoUrl} alt="Delivery proof" className="mt-2 h-28 w-full rounded-xl object-cover" />
            )}
          </Field>
          <button type="button" className="btn-ghost w-full" onClick={captureGps}>
            <MapPin className="h-4 w-4" />
            {coords ? `GPS: ${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}` : "Capture GPS stamp"}
          </button>
          <Field label="Note (optional)">
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Left with security, 2 cartons…" />
          </Field>
        </div>
        <div>
          <p className="label">Recipient signature</p>
          <SignaturePad onChange={setSignatureUrl} />
          <p className="mt-3 text-xs text-graphite-500">
            At least one proof is required: signature, photo, or the correct delivery PIN.
            Submitting marks the shipment <strong>Delivered</strong> with a timestamp
            {coords ? " and GPS stamp" : ""}.
          </p>
        </div>
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <button className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn-primary px-6 py-3 text-base" onClick={submit} disabled={busy}>
          {busy ? "Saving…" : "Confirm delivery"}
        </button>
      </div>
    </Modal>
  );
}
