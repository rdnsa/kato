/**
 * Opens the rear camera when there is one. Laptops have no "environment"
 * camera and some browsers reject the constraint outright, so retry with any camera.
 */
export async function openCamera(video: MediaTrackConstraints = {}): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, ...video }, audio: false });
  } catch (error) {
    if (error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "SecurityError")) throw error;
    return navigator.mediaDevices.getUserMedia({ video: true, audio: false });
  }
}

/** Torch is a Chromium-on-Android capability today; elsewhere the toggle stays hidden. */
export function hasTorch(stream: MediaStream | null): boolean {
  const track = stream?.getVideoTracks()[0];
  const caps = track?.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined;
  return Boolean(caps?.torch);
}

export async function setTorch(stream: MediaStream | null, on: boolean): Promise<boolean> {
  const track = stream?.getVideoTracks()[0];
  if (!track) return false;
  try {
    await track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
    return on;
  } catch {
    return false;
  }
}

/** Pages cannot open the browser's permission settings, so we tell people where the switch is. */
export function cameraSettingsSteps(ua = navigator.userAgent): string[] {
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (ios && /CriOS|FxiOS|EdgiOS/.test(ua)) {
    return ["Buka Pengaturan iPhone, lalu pilih browser yang kamu pakai.", "Aktifkan Kamera."];
  }
  if (ios) {
    return ["Ketuk ikon aA di bilah alamat.", "Pilih Pengaturan Situs Web, lalu Kamera.", "Pilih Izinkan."];
  }
  if (/Android/.test(ua)) {
    return ["Ketuk ikon di kiri alamat situs.", "Pilih Izin, lalu Kamera, lalu Izinkan."];
  }
  return ["Klik ikon di kiri alamat situs.", "Ubah izin Kamera menjadi Izinkan."];
}
