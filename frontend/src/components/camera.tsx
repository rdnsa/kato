import { Camera as CameraIcon, ChevronLeft, CircleCheck, LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** Longest edge sent to the server; the API re-encodes to 1600px anyway. */
const MAX_EDGE = 2048;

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
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState(false);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const start = useCallback(async () => {
    setStage("starting");
    if (!navigator.mediaDevices?.getUserMedia) return setStage("fallback");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setStage("live");
    } catch {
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

  const keep = (blob: Blob) => {
    setPhoto({ blob, url: URL.createObjectURL(blob) });
    setError(null);
    setStage("review");
    setFlash(true);
    setTimeout(() => setFlash(false), 2200);
  };

  const shoot = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const scale = Math.min(1, MAX_EDGE / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => blob && keep(blob), "image/jpeg", 0.88);
  };

  const retake = () => {
    setPhoto(null);
    setError(null);
    if (streamRef.current) return setStage("live");
    setStage("fallback");
    fileRef.current?.click();
  };

  const confirm = async () => {
    if (!photo) return;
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
      <video
        ref={videoRef}
        playsInline
        muted
        className={`absolute inset-0 size-full object-cover ${stage === "live" ? "" : "invisible"}`}
      />
      {photo && stage === "review" && (
        <img src={photo.url} alt="Pratinjau foto yang baru diambil" className="absolute inset-0 size-full object-cover" />
      )}

      <button
        type="button"
        onClick={onClose}
        disabled={busy}
        className="absolute top-[max(1rem,env(safe-area-inset-top))] left-4 grid size-11 place-items-center rounded-full bg-page text-ink shadow-[0_4px_16px_rgb(0_0_0/0.25)]"
        aria-label="Kembali"
      >
        <ChevronLeft className="size-6" />
      </button>

      {flash && (
        <div role="status" className="anim-toast absolute inset-x-4 top-[max(4.5rem,calc(env(safe-area-inset-top)+3.5rem))] mx-auto flex max-w-sm items-center gap-2.5 rounded-full bg-success/90 px-4 py-3 text-sm font-medium backdrop-blur">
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
            Kamera tidak bisa dibuka di halaman ini. Izinkan akses kamera di browser, atau pakai kamera bawaan ponsel.
          </p>
          <div className="flex flex-col gap-3">
            <button type="button" onClick={() => fileRef.current?.click()} className="min-h-12 rounded-full bg-page px-6 font-semibold text-ink">
              Buka kamera ponsel
            </button>
            <button type="button" onClick={() => void start()} className="min-h-11 text-sm text-page/80 underline">
              Coba izinkan lagi
            </button>
          </div>
        </div>
      )}

      {stage === "review" && (
        <div className="safe-bottom absolute inset-x-0 bottom-0 flex justify-center px-6">
          <div className="anim-rise w-full max-w-xs rounded-[28px] bg-page/90 p-3.5 text-ink shadow-[0_12px_40px_rgb(0_0_0/0.35)] backdrop-blur-xl">
            <p className="px-2 pt-1 pb-3 text-sm">Pastikan foto jelas dan seluruh kondisi toilet terlihat.</p>
            {error && (
              <p role="alert" className="mx-1 mb-3 rounded-2xl bg-danger/10 px-3 py-2 text-sm text-danger">
                {error}
              </p>
            )}
            <button
              type="button"
              onClick={() => void confirm()}
              disabled={busy}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-info font-semibold text-page disabled:opacity-70"
            >
              {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
              {busy ? "Mengirim…" : confirmLabel}
            </button>
            <button
              type="button"
              onClick={retake}
              disabled={busy}
              className="mt-2 min-h-12 w-full rounded-full bg-ink/[0.07] font-semibold text-danger disabled:opacity-50"
            >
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
          if (file) keep(file);
        }}
      />
    </div>,
    document.body,
  );
}
