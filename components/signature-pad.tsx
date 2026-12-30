"use client";

/**
 * SignaturePad - HTML5 canvas signature input.
 *
 *  - Mouse + touch (works on phones/tablets)
 *  - "Clear" button to redo
 *  - Reports whether the user has drawn anything (so the parent can disable Submit)
 *  - Keeps the signature when the pad changes size (phone turned, keyboard opened)
 *  - Returns a PNG Blob via `getBlob()`, or null when nothing is drawn
 *
 * Usage:
 *   const ref = useRef<SignaturePadHandle>(null);
 *   <SignaturePad ref={ref} onChangeIsEmpty={setEmpty} />
 *   const blob = await ref.current!.getBlob();
 */
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";

export type SignaturePadHandle = {
  clear: () => void;
  getBlob: () => Promise<Blob | null>;
  isEmpty: () => boolean;
};

type Props = {
  height?: number;
  onChangeIsEmpty?: (empty: boolean) => void;
};

type Point = { x: number; y: number };

export const SignaturePad = forwardRef<SignaturePadHandle, Props>(function SignaturePad(
  { height = 200, onChangeIsEmpty },
  externalRef
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const strokeStartedRef = useRef(false);
  const lastPointRef = useRef<Point | null>(null);
  // Changing a canvas's size erases it, so the lines are kept here and drawn
  // again. Points are in full-size pixels; `scaleRef` is below 1 only while the
  // pad is too small for the signature.
  const strokesRef = useRef<Point[][]>([]);
  const extentRef = useRef<Point>({ x: 0, y: 0 });
  const scaleRef = useRef(1);
  const [empty, setEmpty] = useState(true);

  // Match the canvas to its container, accounting for device pixel ratio so
  // strokes stay crisp on retina screens, and redraw the signature.
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = c.getBoundingClientRect();
      const width = Math.floor(rect.width * dpr);
      const height = Math.floor(rect.height * dpr);
      if (!width || !height || (c.width === width && c.height === height)) return;
      c.width = width;
      c.height = height;
      const ctx = c.getContext("2d");
      if (!ctx) return;
      const extent = extentRef.current;
      const scale = Math.min(1, rect.width / (extent.x + 2), rect.height / (extent.y + 2));
      scaleRef.current = scale;
      ctx.scale(dpr * scale, dpr * scale);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#0A0A0A";
      for (const stroke of strokesRef.current) {
        ctx.beginPath();
        stroke.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.stroke();
      }
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(c);
    window.addEventListener("resize", resize); // also covers a new pixel ratio
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, []);

  const updateEmpty = useCallback(
    (next: boolean) => {
      setEmpty(next);
      onChangeIsEmpty?.(next);
    },
    [onChangeIsEmpty]
  );

  const pointFrom = (e: PointerEvent | React.PointerEvent) => {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    const scale = scaleRef.current;
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  };

  const handlePointerDown: React.PointerEventHandler<HTMLCanvasElement> = (e) => {
    e.preventDefault();
    const c = canvasRef.current!;
    c.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    strokeStartedRef.current = false;
    lastPointRef.current = pointFrom(e);
  };

  const handlePointerMove: React.PointerEventHandler<HTMLCanvasElement> = (e) => {
    if (!drawingRef.current) return;
    const c = canvasRef.current!;
    const ctx = c.getContext("2d");
    if (!ctx || !lastPointRef.current) return;
    const p = pointFrom(e);
    // A stroke counts from its first line, so a tap alone is not a signature.
    if (!strokeStartedRef.current) {
      strokeStartedRef.current = true;
      strokesRef.current.push([lastPointRef.current]);
      updateEmpty(false);
    }
    strokesRef.current[strokesRef.current.length - 1].push(p);
    // Ink outside the pad was never visible, so it needs no room.
    const scale = scaleRef.current;
    for (const { x, y } of [lastPointRef.current, p]) {
      extentRef.current = {
        x: Math.max(extentRef.current.x, Math.min(x, c.clientWidth / scale)),
        y: Math.max(extentRef.current.y, Math.min(y, c.clientHeight / scale)),
      };
    }
    ctx.beginPath();
    ctx.moveTo(lastPointRef.current.x, lastPointRef.current.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    lastPointRef.current = p;
  };

  const handlePointerUp: React.PointerEventHandler<HTMLCanvasElement> = (e) => {
    drawingRef.current = false;
    lastPointRef.current = null;
    canvasRef.current?.releasePointerCapture(e.pointerId);
  };

  const handleClear = () => {
    const c = canvasRef.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    strokesRef.current = [];
    extentRef.current = { x: 0, y: 0 };
    scaleRef.current = 1;
    drawingRef.current = false;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.scale(dpr, dpr);
    updateEmpty(true);
  };

  useImperativeHandle(
    externalRef,
    () => ({
      clear: handleClear,
      isEmpty: () => empty,
      getBlob: () =>
        new Promise<Blob | null>((resolve) => {
          const c = canvasRef.current;
          if (!c || !strokesRef.current.length) return resolve(null);
          // Render onto a clean white background so it looks good in the PDF.
          const tmp = document.createElement("canvas");
          tmp.width = c.width;
          tmp.height = c.height;
          const tctx = tmp.getContext("2d");
          if (!tctx) return resolve(null);
          tctx.fillStyle = "#ffffff";
          tctx.fillRect(0, 0, tmp.width, tmp.height);
          tctx.drawImage(c, 0, 0);
          tmp.toBlob((b) => resolve(b), "image/png");
        }),
    }),
    [empty]
  );

  return (
    <div className="space-y-2">
      <div
        className="relative overflow-hidden rounded-xl2 border border-line bg-white shadow-soft"
        style={{ height }}
      >
        <canvas
          ref={canvasRef}
          className="block h-full w-full touch-none cursor-crosshair"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />
        {empty && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[14px] text-ink-subtle">
            Sign here ·  draw with mouse or finger
          </div>
        )}
      </div>
      <div className="flex justify-end">
        <button
          type="button"
          onClick={handleClear}
          disabled={empty}
          className="text-[12.5px] text-ink-muted hover:text-ink transition-colors disabled:opacity-40"
        >
          Clear signature
        </button>
      </div>
    </div>
  );
});
