"use client";

import { useRef, useState } from "react";

import { Button } from "@/components/ui/Button";
import { Label } from "@/components/ui/Field";
import { SignaturePad, type SignaturePadHandle } from "@/components/signature-pad";

/**
 * The one sign-off step on a ticket or installation: the customer signs on the
 * assignee's device, then an optional photo of the customer is offered
 * (CR-001, FR-SIG-07). Choosing "Take photo" or "Skip" submits everything in
 * one request.
 *
 * The confirmed signature is kept while the photo is offered, because the pad
 * goes blank when the window resizes - as it can when a phone's camera opens.
 * It also lets a failed request be retried without signing again.
 */
export function CustomerSignatureStep({
  kind,
  name,
  onNameChange,
  busy,
  onSubmit,
}: {
  kind: "ticket" | "installation";
  name: string;
  onNameChange: (name: string) => void;
  busy: boolean;
  onSubmit: (signature: Blob, signerName: string, photo: File | null) => void | Promise<void>;
}) {
  const padRef = useRef<SignaturePadHandle>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const [empty, setEmpty] = useState(true);
  const [signature, setSignature] = useState<Blob | null>(null);

  const confirmSignature = async () => {
    setSignature((await padRef.current?.getBlob()) ?? null);
  };

  const signAgain = () => {
    setSignature(null);
    setEmpty(true); // the pad comes back blank
  };

  return (
    <div className="border-t border-line pt-5">
      <p className="text-[11px] uppercase tracking-[0.16em] text-ink-subtle">
        Customer signature
      </p>
      <p className="mt-1 text-[12.5px] text-ink-muted">
        Capture the customer&rsquo;s signature to close the {kind}.
      </p>

      {!signature ? (
        <>
          <div className="mt-3">
            <Label htmlFor="cust_name" required>Customer name</Label>
            <input
              id="cust_name"
              value={name}
              onChange={(e) => onNameChange(e.target.value)}
              className="w-full rounded-xl2 border border-line bg-white px-3 py-2.5 text-[14px] text-ink
                         transition-all hover:border-line-strong focus:border-ink focus:outline-none
                         focus:ring-2 focus:ring-ink/10"
              placeholder="Full name"
            />
          </div>
          <div className="mt-3">
            <SignaturePad ref={padRef} onChangeIsEmpty={setEmpty} height={160} />
          </div>
          <Button
            type="button"
            variant="primary"
            size="md"
            disabled={empty || name.trim().length < 2}
            onClick={confirmSignature}
            className="mt-3 w-full"
          >
            Submit customer signature
          </Button>
        </>
      ) : (
        <div className="mt-3 rounded-xl2 border border-line bg-surface-raised p-4">
          <p className="text-[14px] font-medium text-ink">Take a photo of the customer?</p>
          <input
            ref={photoRef}
            type="file"
            // The formats the PDF can show. `capture` opens the camera on a phone.
            accept="image/jpeg,image/png"
            capture="environment"
            className="hidden"
            aria-label="Photo of the customer"
            onChange={(e) => {
              const photo = e.target.files?.[0];
              e.target.value = ""; // so the same photo can be picked again
              if (photo) void onSubmit(signature, name, photo);
            }}
          />
          <div className="mt-3 flex gap-2">
            <Button
              type="button"
              variant="primary"
              size="md"
              loading={busy}
              onClick={() => photoRef.current?.click()}
              className="flex-1"
            >
              Take photo
            </Button>
            <Button
              type="button"
              variant="outline"
              size="md"
              disabled={busy}
              onClick={() => void onSubmit(signature, name, null)}
              className="flex-1"
            >
              Skip
            </Button>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={signAgain}
            className="mt-3 text-[12.5px] text-ink-muted transition-colors hover:text-ink disabled:opacity-40"
          >
            Sign again
          </button>
        </div>
      )}
    </div>
  );
}
