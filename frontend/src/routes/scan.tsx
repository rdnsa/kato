import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ChevronLeft, CircleCheck, ScanLine } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { tokenFromScan } from "../lib/qr";

export const Route = createFileRoute("/scan")({
  component: Scan,
});

/** Chromium ships BarcodeDetector; Safari does not, so iOS falls back to the system camera. */
interface Detector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
declare const BarcodeDetector: { new (options: { formats: string[] }): Detector } | undefined;

type State = "starting" | "scanning" | "found" | "unsupported" | "denied" | "foreign";

/** Figma "Sqan QR Pelapor FIX": live camera with a QR frame; a hit opens the report form. */
function Scan() {
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<State>("starting");

  useEffect(() => {
    if (typeof BarcodeDetector === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setState("unsupported");
      return;
    }
    const detector = new BarcodeDetector({ formats: ["qr_code"] });
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let stopped = false;

    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play().catch(() => {});
        setState("scanning");
        timer = setInterval(async () => {
          const codes = await detector.detect(video).catch(() => []);
          for (const code of codes) {
            const token = tokenFromScan(code.rawValue);
            if (!token) {
              setState("foreign");
              continue;
            }
            clearInterval(timer);
            setState("found");
            setTimeout(() => void navigate({ to: "/r/$qrToken", params: { qrToken: token } }), 600);
            return;
          }
        }, 300);
      } catch {
        setState("denied");
      }
    })();

    return () => {
      stopped = true;
      clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [navigate]);

  const live = state === "scanning" || state === "found" || state === "foreign";

  return (
    <div className="fixed inset-0 bg-black text-page">
      <video ref={videoRef} playsInline muted className={`absolute inset-0 size-full object-cover ${live ? "" : "invisible"}`} />

      <button
        type="button"
        onClick={() => history.length > 1 ? history.back() : void navigate({ to: "/" })}
        className="absolute top-[max(1rem,env(safe-area-inset-top))] left-4 z-10 grid size-11 place-items-center rounded-full bg-page text-ink"
        aria-label="Kembali"
      >
        <ChevronLeft className="size-6" />
      </button>

      {live && (
        <div className="absolute inset-0 grid place-items-center" aria-hidden>
          <div className="relative size-64">
            {["top-0 left-0 border-t-4 border-l-4 rounded-tl-3xl", "top-0 right-0 border-t-4 border-r-4 rounded-tr-3xl", "bottom-0 left-0 border-b-4 border-l-4 rounded-bl-3xl", "bottom-0 right-0 border-b-4 border-r-4 rounded-br-3xl"].map((corner) => (
              <span key={corner} className={`absolute size-12 border-page ${corner}`} />
            ))}
          </div>
        </div>
      )}

      <div className="safe-bottom absolute inset-x-0 bottom-0 flex flex-col items-center gap-4 px-6 pt-6">
        {state === "found" ? (
          <p role="status" className="anim-toast flex items-center gap-2 rounded-full bg-success px-4 py-2.5 text-sm font-medium">
            <CircleCheck className="size-4" aria-hidden /> QR terdeteksi · Membuka laporan…
          </p>
        ) : state === "foreign" ? (
          <p role="status" className="rounded-full bg-ink/70 px-4 py-2.5 text-sm backdrop-blur">
            QR ini bukan stiker Kato. Arahkan ke QR di pintu toilet.
          </p>
        ) : state === "scanning" ? (
          <p className="rounded-full bg-ink/60 px-4 py-2.5 text-sm backdrop-blur">Arahkan kamera ke QR di pintu toilet</p>
        ) : null}
      </div>

      {(state === "unsupported" || state === "denied") && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-8 text-center">
          <ScanLine className="size-10 text-page/70" aria-hidden />
          <h1 className="text-heading font-semibold">
            {state === "denied" ? "Akses kamera ditolak" : "Pakai kamera bawaan ponsel"}
          </h1>
          <p className="max-w-xs text-sm text-page/80">
            {state === "denied"
              ? "Izinkan kamera di pengaturan browser, atau buka aplikasi Kamera dan arahkan ke QR di pintu toilet."
              : "Browser ini belum bisa memindai QR. Buka aplikasi Kamera, arahkan ke QR di pintu toilet, lalu ketuk tautan yang muncul."}
          </p>
        </div>
      )}
    </div>
  );
}
