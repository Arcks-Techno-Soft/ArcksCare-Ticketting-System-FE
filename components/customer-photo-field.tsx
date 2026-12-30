"use client";

import { useRef } from "react";

import { Button } from "@/components/ui/Button";

/** The optional photo of the customer on the two field-signing pages (FR-SIG-08). */
export function CustomerPhotoField({
  photo,
  onChange,
}: {
  photo: File | null;
  onChange: (photo: File | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div>
      <p className="text-[13px] font-medium text-ink">
        Photo of the customer <span className="font-normal text-ink-subtle">(optional)</span>
      </p>
      <input
        ref={inputRef}
        type="file"
        // The formats the PDF can show. `capture` opens the camera on a phone.
        accept="image/jpeg,image/png"
        capture="environment"
        className="hidden"
        aria-label="Photo of the customer"
        onChange={(e) => {
          const picked = e.target.files?.[0];
          e.target.value = ""; // so the same photo can be picked again
          if (picked) onChange(picked);
        }}
      />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" size="md" onClick={() => inputRef.current?.click()}>
          {photo ? "Retake photo" : "Take photo"}
        </Button>
        {photo && (
          <>
            <span className="min-w-0 truncate text-[13px] text-ink-muted">{photo.name}</span>
            <button
              type="button"
              onClick={() => onChange(null)}
              className="text-[12.5px] text-ink-muted transition-colors hover:text-ink"
            >
              Remove
            </button>
          </>
        )}
      </div>
    </div>
  );
}
