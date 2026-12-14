import { Camera as CameraIcon, ChevronLeft, CircleCheck, LoaderCircle, Zap, ZapOff } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cameraSettingsSteps, hasTorch, openCamera, setTorch } from "../lib/camera";

/** The server stores photos as sent, so the browser does the resizing. */
const MAX_EDGE = 1600;

/** Average brightness 0-255 below which a photo counts as black (lens covered, lights off). */
const DARK_LUMA = 22;

/** Mean brightness of a 32x32 thumbnail of the canvas. */
function meanLuma(canvas: HTMLCanvasElement): number {
  const small = document.createElement("canvas");
  small.width = small.height = 32;
  const ctx = small.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(canvas, 0, 0, 32, 32);
  const px = ctx.getImageData(0, 0, 32, 32).data;
  let sum = 0;
  for (let i = 0; i < px.length; i += 4) sum += 0.299 * px[i]! + 0.587 * px[i + 1]! + 0.114 * px[i + 2]!;
  return sum / (px.length / 4);
}

interface Shot {
  blob: Blob;
  dark: boolean;
}

/** Draws onto a canvas and re-encodes: applies the rotation, drops EXIF/GPS, turns HEIC into JPEG. */
function toJpeg(source: CanvasImageSource, width: number, height: number): Promise<Shot> {
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height);
  const dark = meanLuma(canvas) < DARK_LUMA;
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve({ blob, dark }) : reject(new Error("encode failed"))), "image/jpeg", 0.82));
}

type Stage = "starting" | "live" | "review" | "fallback";

interface CameraProps {
  /** Called with the confirmed JPEG. Resolve to close; throw to keep the photo and show the error. */
  onConfirm: (photo: Blob) => Promise<void>;
  onClose: () => void;
  confirmLabel?: string;
}

/**
 * Full-screen camera. Photos come from the live camera only (BR-21 asks for
 * on-the-spot evidence), with the OS camera input as the fallback where
 * `getUserMedia` is unavailable or denied; `capture` still skips the gallery
 * on most phones.
 */
export function CameraCapture({ onConfirm, onClose, confirmLabel = "Kirim foto" }: CameraProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<Stage>("starting");
  const [photo, setPhoto] = useState<{ blob: Blob; url: string; dark: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState(false);
  const [torch, setTorchState] = useState<boolean | null>(null);
  const [denied, setDenied] = useState(false);
  const [retries, setRetries] = useState(0);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const start = useCallback(async () => {
    setStage("starting");
    if (!navigator.mediaDevices?.getUserMedia) return setStage("fallback");
    try {
      const stream = await openCamera({ width: { ideal: 1920 }, height: { ideal: 1440 } });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setTorchState(hasTorch(stream) ? false : null);
      setStage("live");
    } catch {
      setDenied(true);
      setStage("fallback");
    }
  }, []);

  useEffect(() => {
    void start();
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      stop();
      document.body.style.overflow = overflow;
    };
  }, [start, stop]);

  useEffect(() => () => void (photo && URL.revokeObjectURL(photo.url)), [photo]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const toggleTorch = async (on: boolean) => setTorchState(await setTorch(streamRef.current, on));

  const keep = ({ blob, dark }: Shot) => {
    if (torch) void toggleTorch(false);
    setPhoto({ blob, dark, url: URL.createObjectURL(blob) });
    setError(dark ? "Foto terlalu gelap, kondisi toilet tidak terlihat. Nyalakan lampu atau senter, lalu foto ulang." : null);
    setStage("review");
    setFlash(true);
    setTimeout(() => setFlash(false), 2200);
  };

  const shoot = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    void toJpeg(video, video.videoWidth, video.videoHeight).then(keep);
  };

  const retake = () => {
    setPhoto(null);
    setError(null);
    if (streamRef.current) return setStage("live");
    setStage("fallback");
    fileRef.current?.click();
  };

  const confirm = async () => {
    if (!photo || photo.dark) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm(photo.blob);
      stop();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Foto gagal dikirim. Coba lagi.");
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Kamera" className="fixed inset-0 z-50 bg-black text-page">
      <video ref={videoRef} playsInline muted className={`absolute inset-0 size-full object-cover ${stage === "live" ? "" : "invisible"}`} />
      {photo && stage === "review" && <img src={photo.url} alt="Pratinjau foto yang baru diambil" className="absolute inset-0 size-full object-cover" />}

      <button
        type="button"
        onClick={onClose}
        disabled={busy}
        className="absolute top-[max(1rem,env(safe-area-inset-top))] left-4 grid size-11 place-items-center rounded-full glass-dark"
        aria-label="Kembali"
      >
        <ChevronLeft className="size-6" />
      </button>

      {stage === "live" && torch !== null && <TorchButton on={torch} onToggle={() => void toggleTorch(!torch)} />}

      {flash && (
        <div
          role="status"
          className="anim-toast absolute inset-x-4 top-[max(4.5rem,calc(env(safe-area-inset-top)+3.5rem))] mx-auto flex max-w-sm items-center gap-2.5 rounded-full bg-success/90 px-4 py-3 text-sm font-medium backdrop-blur"
        >
          <CircleCheck className="size-5" aria-hidden /> Foto berhasil diambil
        </div>
      )}

      {stage === "starting" && (
        <div className="absolute inset-0 grid place-items-center text-sm text-page/80">
          <span className="flex items-center gap-2">
            <LoaderCircle className="size-4 animate-spin" aria-hidden /> Membuka kamera…
          </span>
        </div>
      )}

      {stage === "live" && (
        <div className="safe-bottom absolute inset-x-0 bottom-0 flex justify-center pt-6">
          <button
            type="button"
            onClick={shoot}
            className="grid size-20 place-items-center rounded-full border-4 border-page/90 transition-transform active:scale-95"
            aria-label="Ambil foto"
          >
            <span className="size-16 rounded-full bg-page" />
          </button>
        </div>
      )}

      {stage === "fallback" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 px-8 text-center">
          <CameraIcon className="size-10 text-page/70" aria-hidden />
          <p className="max-w-xs text-sm text-page/80">
            {denied
              ? "Akses kamera ditolak. Izinkan kamera agar bisa memotret dari sini, atau pakai kamera bawaan ponsel."
              : "Browser ini tidak bisa membuka kamera dari halaman. Pakai kamera bawaan ponsel."}
          </p>
          {error && (
            <p role="alert" className="max-w-xs rounded-xl bg-danger/15 px-3 py-2 text-sm text-page">
              {error}
            </p>
          )}
          <div className="flex w-full max-w-xs flex-col gap-3">
            {denied && (
              <CameraAccessHelp
                retried={retries > 0}
                onRetry={() => {
                  setRetries((n) => n + 1);
                  void start();
                }}
              />
            )}
            <button type="button" onClick={() => fileRef.current?.click()} className="min-h-12 rounded-lg bg-page px-6 font-medium text-ink">
              Pakai kamera bawaan ponsel
            </button>
          </div>
        </div>
      )}

      {stage === "review" && (
        <div className="safe-bottom absolute inset-x-0 bottom-0 flex justify-center px-6">
          <div className="anim-rise w-full max-w-xs glass-float rounded-card p-3.5 text-ink [--glass-alpha:0.82]">
            <p className="px-2 pt-1 pb-3 text-sm">Pastikan foto jelas dan seluruh kondisi toilet terlihat.</p>
            {error && (
              <p role="alert" className="mx-1 mb-3 rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">
                {error}
              </p>
            )}
            <button
              type="button"
              onClick={() => void confirm()}
              disabled={busy || photo?.dark}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-primary font-medium text-white disabled:opacity-50"
            >
              {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
              {busy ? "Mengirim…" : confirmLabel}
            </button>
            <button type="button" onClick={retake} disabled={busy} className="mt-2 min-h-12 w-full rounded-lg bg-ink/[0.05] font-medium text-danger disabled:opacity-50">
              Foto ulang
            </button>
          </div>
        </div>
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          createImageBitmap(file, { imageOrientation: "from-image" })
            .then((bitmap) => toJpeg(bitmap, bitmap.width, bitmap.height).finally(() => bitmap.close()))
            .then(keep)
            .catch(() => setError("Foto tidak dapat dibaca. Ambil ulang dengan kamera."));
        }}
      />
    </div>,
    document.body,
  );
}

/** Top-right light toggle, shown only when the camera reports a torch. */
export function TorchButton({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={on}
      aria-label={on ? "Matikan lampu kilat" : "Nyalakan lampu kilat"}
      className={`absolute top-[max(1rem,env(safe-area-inset-top))] right-4 z-10 grid size-11 place-items-center rounded-full shadow-[0_4px_12px_rgb(0_0_0/0.2)] transition-colors duration-200 ${
        on ? "bg-warning-tint text-ink" : "glass-dark"
      }`}
    >
      {on ? <Zap className="size-5" fill="currentColor" aria-hidden /> : <ZapOff className="size-5" aria-hidden />}
    </button>
  );
}

/**
 * Shown on the dark camera screens after access fails. The first tap asks the browser again;
 * once that also fails the browser has blocked the site, so we show where to change it.
 */
/** `reload` suits screens with nothing to lose; the report form keeps its text by retrying in place. */
export function CameraAccessHelp({ onRetry, retried, reload = false }: { onRetry: () => void; retried: boolean; reload?: boolean }) {
  return (
    <div className="flex w-full max-w-xs flex-col gap-3">
      {retried ? (
        <>
          <ol className="list-decimal space-y-1.5 rounded-lg bg-page/10 py-3 pr-4 pl-9 text-left text-sm text-page/90">
            {[...cameraSettingsSteps(), reload ? "Muat ulang halaman." : "Kembali ke sini, lalu ketuk Coba lagi."].map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <button type="button" onClick={reload ? () => location.reload() : onRetry} className="min-h-12 rounded-lg bg-primary px-6 font-medium text-white">
            {reload ? "Muat ulang halaman" : "Coba lagi"}
          </button>
        </>
      ) : (
        <button type="button" onClick={onRetry} className="min-h-12 rounded-lg bg-primary px-6 font-medium text-white">
          Izinkan akses kamera
        </button>
      )}
    </div>
  );
}
