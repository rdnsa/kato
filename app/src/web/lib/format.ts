/** Campus time. Every timestamp shown to people is WIB, whatever the device's zone. */
const ZONE = "Asia/Jakarta";

const dateTime = new Intl.DateTimeFormat("id-ID", {
  timeZone: ZONE,
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
const dateOnly = new Intl.DateTimeFormat("id-ID", { timeZone: ZONE, day: "numeric", month: "short", year: "numeric" });
const timeOnly = new Intl.DateTimeFormat("id-ID", { timeZone: ZONE, hour: "2-digit", minute: "2-digit" });
const isoDay = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" });

export const formatDateTime = (iso: string) => `${dateTime.format(new Date(iso))} WIB`;
export const formatTime = (iso: string) => timeOnly.format(new Date(iso));
/** Accepts an ISO instant or a plain `YYYY-MM-DD` day. */
export const formatDate = (value: string) =>
  dateOnly.format(new Date(value.length === 10 ? `${value}T12:00:00+07:00` : value));

/** Today's date in WIB as `YYYY-MM-DD`, the format the recap and ticket filters expect. */
export const todayWib = (now = new Date()) => isoDay.format(now);

export const shiftDay = (day: string, days: number) => {
  const d = new Date(`${day}T12:00:00+07:00`);
  d.setUTCDate(d.getUTCDate() + days);
  return todayWib(d);
};

export function formatMinutes(minutes: number | null | undefined): string {
  if (minutes == null) return "–";
  const m = Math.round(minutes);
  if (m < 60) return `${m} mnt`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} j ${rest} mnt` : `${h} jam`;
}

export function relativeDeadline(iso: string, now = Date.now()): string {
  const diff = Math.round((new Date(iso).getTime() - now) / 60000);
  if (diff <= 0) return "Batas waktu sudah lewat";
  return `Sisa ${formatMinutes(diff)}`;
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");

/** Backend stores numbers as 62…; show them the way people read them. */
export function formatPhone(digits: string) {
  const m = /^62(\d{3})(\d{4})(\d+)$/.exec(digits);
  return m ? `+62 ${m[1]}-${m[2]}-${m[3]}` : digits;
}
