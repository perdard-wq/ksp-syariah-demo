"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";

export interface SignaturePadHandle {
  toDataURL: () => string | null; // null bila belum cukup goresan
  clear: () => void;
}

/** Kotak tanda tangan (mouse, jari, atau stylus). Menghasilkan PNG data URL. */
const SignaturePad = forwardRef<SignaturePadHandle, { label: string; onChange?: (hasInk: boolean) => void }>(function SignaturePad({ label, onChange }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const strokes = useRef(0);
  const [hasInk, setHasInk] = useState(false);

  useEffect(() => {
    const c = canvasRef.current!;
    const ratio = window.devicePixelRatio || 1;
    const w = c.clientWidth;
    const h = c.clientHeight;
    c.width = w * ratio;
    c.height = h * ratio;
    const ctx = c.getContext("2d")!;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#0B1B3F";
  }, []);

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    canvasRef.current!.setPointerCapture(e.pointerId);
    drawing.current = true;
    const ctx = canvasRef.current!.getContext("2d")!;
    const p = pos(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const ctx = canvasRef.current!.getContext("2d")!;
    const p = pos(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    strokes.current++;
    if (!hasInk && strokes.current > 15) {
      setHasInk(true);
      onChange?.(true);
    }
  };
  const up = () => {
    drawing.current = false;
  };

  const clear = () => {
    const c = canvasRef.current!;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    strokes.current = 0;
    setHasInk(false);
    onChange?.(false);
  };

  useImperativeHandle(ref, () => ({
    toDataURL: () => (strokes.current > 15 ? canvasRef.current!.toDataURL("image/png") : null),
    clear,
  }));

  return (
    <div>
      <div className="flex items-center justify-between mb-1 text-xs">
        <span style={{ color: "var(--muted)" }}>{label}</span>
        <button type="button" onClick={clear} className="underline cursor-pointer" style={{ color: "var(--primary)" }}>
          Hapus &amp; ulangi
        </button>
      </div>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={`${label}. Gunakan mouse, jari, atau stylus untuk menandatangani.`}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerLeave={up}
        className="w-full h-36 rounded-lg touch-none cursor-crosshair"
        style={{ backgroundColor: "#ffffff", border: `1.5px dashed ${hasInk ? "var(--success)" : "var(--border)"}` }}
      />
      <div className="text-[11px] mt-1" style={{ color: hasInk ? "var(--success)" : "var(--muted)" }}>
        {hasInk ? "✓ Tanda tangan terekam" : "Tanda tangani di kotak putih di atas"}
      </div>
    </div>
  );
});

export default SignaturePad;
