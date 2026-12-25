"use client";

import { ImagePlus, Loader2, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { cn } from "@/components/ui/cn";

/**
 * Upload dropzone for room photos: drag & drop or file picker, image-only
 * validation (max 10 MB), instant preview. Reading is exposed both via the
 * `onFileAccepted` callback and the exported `readFileAsDataUrl` helper.
 */

const MAX_BYTES = 10 * 1024 * 1024;

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read the selected file."));
    reader.readAsDataURL(file);
  });
}

const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function validateFile(file: File): string | null {
  if (!ALLOWED_MIME_TYPES.has(file.type.toLowerCase())) {
    return "Please choose a JPG, PNG, or WebP photo.";
  }
  if (file.size > MAX_BYTES) {
    return "That image is larger than 10 MB. Please choose a smaller photo.";
  }
  return null;
}

export function UploadDropzone({
  onFileAccepted,
  onFileCleared,
  disabled = false,
  className,
}: {
  onFileAccepted?: (file: File, dataUrl: string) => void;
  onFileCleared?: () => void;
  disabled?: boolean;
  className?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ name: string; dataUrl: string } | null>(null);
  const [reading, setReading] = useState(false);

  const acceptFile = async (file: File | undefined | null) => {
    if (!file) return;
    const validationError = validateFile(file);
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    setReading(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setPreview({ name: file.name, dataUrl });
      onFileAccepted?.(file, dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read that file.");
    } finally {
      setReading(false);
    }
  };

  const clearFile = () => {
    setPreview(null);
    setError(null);
    if (inputRef.current) inputRef.current.value = "";
    onFileCleared?.();
  };

  return (
    <div className={cn("w-full", className)}>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        disabled={disabled}
        onChange={(event) => void acceptFile(event.target.files?.[0])}
      />

      {preview ? (
        <div className="overflow-hidden rounded-2xl border border-white/15 bg-[#18120d]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={preview.dataUrl}
            alt="Uploaded room preview"
            className="max-h-72 w-full object-cover"
          />
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <p className="truncate text-xs text-white/70">{preview.name}</p>
            <button
              type="button"
              onClick={clearFile}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-xs text-white/70 transition hover:bg-white/10 hover:text-white"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Remove
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={disabled || reading}
          onClick={() => inputRef.current?.click()}
          onDragOver={(event) => {
            event.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragActive(false);
            void acceptFile(event.dataTransfer.files?.[0]);
          }}
          className={cn(
            "flex min-h-48 w-full flex-col items-center justify-center gap-3 rounded-2xl border border-dashed px-6 py-10 text-center transition",
            dragActive
              ? "border-[#c9a25e] bg-[#c9a25e]/10"
              : "border-white/20 bg-white/5 hover:border-white/40 hover:bg-white/10",
            (disabled || reading) && "cursor-not-allowed opacity-50"
          )}
        >
          {reading ? (
            <Loader2 className="h-8 w-8 animate-spin text-[#c9a25e]" aria-hidden="true" />
          ) : dragActive ? (
            <Upload className="h-8 w-8 text-[#c9a25e]" aria-hidden="true" />
          ) : (
            <ImagePlus className="h-8 w-8 text-white/60" aria-hidden="true" />
          )}
          <span className="text-sm font-semibold text-white">
            {reading
              ? "Reading photo…"
              : dragActive
                ? "Drop the photo here"
                : "Drag a room photo here, or click to browse"}
          </span>
          <span className="text-xs text-white/50">
            JPG, PNG or WebP · up to 10 MB · scanned by Mistral 5 Flash
          </span>
        </button>
      )}

      {error ? (
        <p role="alert" className="mt-2 text-xs text-[#e08a6a]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
