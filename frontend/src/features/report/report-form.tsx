import { useNavigate } from "@tanstack/react-router";
import { CloudOff, MapPin } from "lucide-react";
import { useState } from "react";
import { AppHeader, BackNav, Footnote, Screen } from "../../components/brand";
import { CameraCapture } from "../../components/camera";
import { useToast } from "../../components/toast";
import { Button, Chip, Field, Panel, TextArea } from "../../components/ui";
import type { Schemas } from "../../api/client";
import { TOILET_KIND } from "../../lib/labels";
import { deviceId, submitReport } from "../../lib/offline-queue";

type Place = Pick<Schemas["PublicToilet"], "building" | "floor" | "kind" | "label">;

const QUICK_PHRASES = [
  "Lantai basah dan licin",
  "Sabun cuci tangan habis",
  "Tisu habis",
  "Flush toilet rusak",
  "Kloset tersumbat",
  "Air tidak mengalir",
  "Bau tidak sedap",
  "Tempat sampah penuh",
];

/** Description, quick phrases, then the camera sends the report for one known toilet. */
export function ReportForm({
  place,
  minChars,
  target,
  onChangePlace,
}: {
  place: Place;
  minChars: number;
  target: { qrToken: string; toiletId?: never } | { toiletId: string; qrToken?: never };
  onChangePlace?: () => void;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const [description, setDescription] = useState("");
  const [touched, setTouched] = useState(false);
  const [camera, setCamera] = useState(false);
  const [queued, setQueued] = useState(false);
  // One id per report attempt, so a resend after a dropped connection cannot create a second ticket.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());

  const min = minChars;
  const length = description.trim().length;
  const tooShort = length < min;

  const addPhrase = (phrase: string) => {
    setDescription((current) => {
      const text = current.trim();
      if (text.toLowerCase().includes(phrase.toLowerCase())) return current;
      return text ? `${text.replace(/[.,]$/, "")}, ${phrase.toLowerCase()}` : phrase;
    });
  };

  const send = async (photo: Blob) => {
    const result = await submitReport({
      clientRequestId: requestId,
      ...target,
      description: description.trim(),
      deviceId: deviceId(),
      photo,
      queuedAt: Date.now(),
    });
    setCamera(false);
    if (result.kind === "queued") {
      setQueued(true);
      return;
    }
    toast("Laporan terkirim");
    void navigate({ to: "/s/$number", params: { number: result.receipt.ticket_number } });
  };

  if (queued) {
    return (
      <Screen>
        <AppHeader action={<BackNav fallback="/lapor" onBack={onChangePlace} />} />
        <main className="pane flex flex-1 flex-col gap-4 pt-6">
          <CloudOff className="size-8 text-muted" aria-hidden />
          <h1 className="text-title font-semibold">Laporan disimpan di ponsel ini</h1>
          <p className="text-muted">Sinyal sedang tidak ada. Laporan dan fotonya terkirim otomatis begitu ponsel kembali online, selama halaman Kato dibuka lagi.</p>
          <Button
            variant="secondary"
            className="self-start"
            onClick={() => {
              setQueued(false);
              setDescription("");
              setRequestId(crypto.randomUUID());
            }}
          >
            Buat laporan lain
          </Button>
        </main>
        <Footnote />
      </Screen>
    );
  }

  return (
    <Screen>
      <AppHeader action={<BackNav fallback="/lapor" onBack={onChangePlace} />} />
      <main className="pane flex flex-1 flex-col pt-6 lg:justify-center">
        <div className="split">
          <div>
            <h1 className="text-display font-semibold">Laporkan kondisi toilet</h1>
            <p className="mt-2 text-muted lg:mt-4 lg:text-lg">{target.qrToken ? "Lokasi terisi otomatis dari QR yang kamu pindai." : "Lokasi yang kamu pilih."}</p>

            <Panel className="mt-6" aria-label="Lokasi toilet">
              <dl className="grid grid-cols-2 gap-x-3 gap-y-4">
                <LocationItem label="Gedung" value={`${place.building} Lt. ${place.floor}`} wide />
                <LocationItem label="Zona" value={place.label} />
                <LocationItem label="Peruntukan" value={TOILET_KIND[place.kind]} />
              </dl>
              {onChangePlace && (
                <Button size="sm" variant="ghost" className="mt-3 -ml-2" onClick={onChangePlace}>
                  Ganti lokasi
                </Button>
              )}
            </Panel>
          </div>

          <form
            className="split-side mt-8 flex flex-col"
            onSubmit={(e) => {
              e.preventDefault();
              setTouched(true);
              if (!tooShort) setCamera(true);
            }}
          >
            <h2 className="text-heading font-semibold">Deskripsi masalah</h2>
            <Field
              label="Ceritakan yang kamu lihat"
              className="mt-3"
              error={touched && tooShort ? `Tulis minimal ${min} karakter (sekarang ${length}).` : null}
              hint={`Minimal ${min} karakter. Pilih laporan cepat di bawah.`}
            >
              {({ id, describedBy, invalid }) => (
                <TextArea
                  id={id}
                  aria-describedby={describedBy}
                  invalid={invalid}
                  value={description}
                  maxLength={1000}
                  onChange={(e) => setDescription(e.target.value)}
                  onBlur={() => setTouched(true)}
                  placeholder="Contoh: lantai basah dan sabun habis"
                />
              )}
            </Field>

            <p className="mt-5 text-xs font-semibold">Laporan cepat</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {QUICK_PHRASES.map((phrase) => (
                <Chip key={phrase} onClick={() => addPhrase(phrase)} selected={description.toLowerCase().includes(phrase.toLowerCase())}>
                  {phrase}
                </Chip>
              ))}
            </div>

            <h2 className="mt-8 text-heading font-semibold">Foto kondisi</h2>
            <p className="mt-1.5 text-sm text-muted">Foto diambil langsung dari kamera saat ini juga, lalu laporan langsung terkirim. Wajah orang jangan ikut terfoto.</p>

            <Button type="submit" className="mt-6 w-full">
              Ambil foto &amp; kirim
            </Button>
          </form>
        </div>
      </main>
      <Footnote />

      {camera && <CameraCapture confirmLabel="Kirim laporan" onClose={() => setCamera(false)} onConfirm={send} />}
    </Screen>
  );
}

function LocationItem({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={wide ? "col-span-2" : undefined}>
      <dt className="text-xs font-semibold">{label}</dt>
      <dd className="mt-1.5 flex h-12 items-center gap-2 rounded-lg bg-ink/[0.04] px-3.5 text-sm">
        {wide && <MapPin className="size-4 shrink-0 text-muted" aria-hidden />}
        <span className="truncate">{value}</span>
      </dd>
    </div>
  );
}
