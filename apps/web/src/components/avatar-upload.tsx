"use client";

import { useRef, useState } from "react";
import Cropper, { type Area } from "react-easy-crop";
import { Avatar, Button, Card } from "@/components/ui";

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

// Draws the cropped region onto a 512px square canvas and returns JPEG bytes.
async function cropToJpeg(src: string, area: Area): Promise<Blob> {
  const img = await loadImage(src);
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  canvas
    .getContext("2d")!
    .drawImage(img, area.x, area.y, area.width, area.height, 0, 0, 512, 512);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Crop failed"))),
      "image/jpeg",
      0.9,
    ),
  );
}

// Photo picker: file select → square crop dialog → cropped Blob via onPick.
// Shows the current/pending image, or the initials fallback.
export function PhotoField({
  name,
  currentUrl,
  onPick,
  onRemove,
  busy,
}: {
  name: string;
  // Existing photo URL (/api/avatar/<id>) — shown until a new pick is made.
  currentUrl?: string | null;
  onPick: (blob: Blob) => void | Promise<void>;
  onRemove?: () => void | Promise<void>;
  busy?: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [rawSrc, setRawSrc] = useState<string | null>(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [area, setArea] = useState<Area | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);

  const openPicker = () => fileRef.current?.click();

  const onFile = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Pick an image file.");
      return;
    }
    setError(null);
    setRawSrc(URL.createObjectURL(file));
    setCrop({ x: 0, y: 0 });
    setZoom(1);
  };

  const confirmCrop = async () => {
    if (!rawSrc || !area) return;
    setWorking(true);
    try {
      const blob = await cropToJpeg(rawSrc, area);
      setPreview((old) => {
        if (old) URL.revokeObjectURL(old);
        return URL.createObjectURL(blob);
      });
      await onPick(blob);
      setRawSrc(null);
    } catch {
      setError("Couldn't process that image — try another one.");
    } finally {
      setWorking(false);
    }
  };

  const shown = preview ?? currentUrl ?? null;

  return (
    <div>
      <div className="flex items-center gap-4">
        <Avatar name={name} src={shown} size="lg" />
        <div className="flex flex-col gap-2">
          <div className="flex gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={openPicker}
            >
              {shown ? "Change photo" : "Add photo"}
            </Button>
            {shown && onRemove && (
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setPreview(null);
                  onRemove();
                }}
              >
                Remove
              </Button>
            )}
          </div>
          <p className="text-xs text-ink-soft">
            Square crop, shown across Discover, Connect, and the concierge.
          </p>
        </div>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}

      {rawSrc && (
        <Card className="mt-4 p-4">
          <div className="relative h-64 w-full overflow-hidden rounded-xl bg-ink/90">
            <Cropper
              image={rawSrc}
              crop={crop}
              zoom={zoom}
              aspect={1}
              cropShape="round"
              showGrid={false}
              onCropChange={setCrop}
              onZoomChange={setZoom}
              onCropComplete={(_, pixels) => setArea(pixels)}
            />
          </div>
          <div className="mt-3 flex items-center gap-3">
            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="flex-1 accent-yale"
              aria-label="Zoom"
            />
            <Button
              type="button"
              variant="ghost"
              onClick={() => setRawSrc(null)}
            >
              Cancel
            </Button>
            <Button type="button" disabled={working} onClick={confirmCrop}>
              {working ? "Saving…" : "Use photo"}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
