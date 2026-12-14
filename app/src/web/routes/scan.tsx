import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ChevronLeft, CircleCheck, ScanLine } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CameraAccessHelp, TorchButton } from "../components/camera";
import { hasTorch, openCamera, setTorch } from "../lib/camera";
import { tokenFromScan } from "../features/report/qr";

export const Route = createFileRoute("/scan")({
  component: Scan,
});

/** Chromium on Android and macOS ships BarcodeDetector; elsewhere (iOS, Safari, Firefox, Windows) jsQR reads the frames. */
interface Detector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
declare const BarcodeDetector: { new (options: { formats: string[] }): Detector } | undefined;

async function makeDetector(): Promise<(video: HTMLVideoElement) => Promise<string[]>> {
  if (typeof BarcodeDetector !== "undefined") {
    const native = new BarcodeDetector({ formats: ["qr_code"] });
    return async (video) => (await native.detect(video).catch(() => [])).map((c) => c.rawValue);
  }
  const { default: jsQR } = await import("jsqr");
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  return async (video) => {
    if (!video.videoWidth) return [];
    // Decoding a full 1080p frame on the main thread stutters on older phones; 640px is plenty for a sticker.
    const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const code = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: "dontInvert" });
    return code ? [code.data] : [];
  };
}

type State = "starting" | "scanning" | "found" | "unsupported" | "denied" | "foreign";

/** Live camera with a QR frame; a hit opens the report form. */
function Scan() {
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<State>("starting");
  const streamRef = useRef<MediaStream | null>(null);
  const [torch, setTorchState] = useState<boolean | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setState("unsupported");
      return;
    }
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let stopped = false;

    setState("starting");
    void (async () => {
      try {
        const [detect, opened] = await Promise.all([makeDetector(), openCamera()]);
        stream = opened;
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        streamRef.current = stream;
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play().catch(() => {});
        setTorchState(hasTorch(stream) ? false : null);
        setState("scanning");
        timer = setInterval(async () => {
          const codes = await detect(video);
          for (const code of codes) {
            const token = tokenFromScan(code);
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
  }, [navigate, attempt]);

  const live = state === "scanning" || state === "found" || state === "foreign";

  return (
    <div className="fixed inset-0 bg-black text-page">
      <video ref={videoRef} playsInline muted className={`absolute inset-0 size-full object-cover ${live ? "" : "invisible"}`} />

      <button
        type="button"
        onClick={() => (history.length > 1 ? history.back() : void navigate({ to: "/" }))}
        className="absolute top-[max(1rem,env(safe-area-inset-top))] left-4 z-10 grid size-11 place-items-center rounded-full glass-dark"
        aria-label="Kembali"
      >
        <ChevronLeft className="size-6" />
      </button>

      {live && torch !== null && <TorchButton on={torch} onToggle={() => void setTorch(streamRef.current, !torch).then(setTorchState)} />}

      {live && (
        <div className="absolute inset-0 grid place-items-center" aria-hidden>
          <div className="relative size-64">
            {[
              "top-0 left-0 border-t-4 border-l-4 rounded-tl-3xl",
              "top-0 right-0 border-t-4 border-r-4 rounded-tr-3xl",
              "bottom-0 left-0 border-b-4 border-l-4 rounded-bl-3xl",
              "bottom-0 right-0 border-b-4 border-r-4 rounded-br-3xl",
            ].map((corner) => (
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
          <p role="status" className="glass-dark rounded-full px-4 py-2.5 text-sm">
            QR ini bukan stiker Kato. Arahkan ke QR di pintu toilet.
          </p>
        ) : state === "scanning" ? (
          <p className="glass-dark rounded-full px-4 py-2.5 text-sm">Arahkan kamera ke QR di pintu toilet</p>
        ) : null}
      </div>

      {(state === "unsupported" || state === "denied") && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-8 text-center">
          <ScanLine className="size-10 text-page/70" aria-hidden />
          <h1 className="text-heading font-semibold">{state === "denied" ? "Akses kamera ditolak" : "Pakai kamera bawaan ponsel"}</h1>
          <p className="max-w-xs text-sm text-page/80">
            {state === "denied"
              ? "Izinkan kamera untuk memindai dari sini, atau buka aplikasi Kamera dan arahkan ke QR di pintu toilet."
              : "Browser ini belum bisa memindai QR. Buka aplikasi Kamera, arahkan ke QR di pintu toilet, lalu ketuk tautan yang muncul."}
          </p>
          {state === "denied" && <CameraAccessHelp reload onRetry={() => setAttempt((n) => n + 1)} retried={attempt > 0} />}
          <Link to="/lapor/manual" className="grid min-h-12 w-full max-w-xs place-items-center rounded-lg bg-page px-5 text-sm font-medium text-ink">
            Pilih lokasi manual
          </Link>
        </div>
      )}
    </div>
  );
}
