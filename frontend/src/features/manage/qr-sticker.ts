import { renderSVG } from "uqr";
import type { Schemas } from "../../api/client";
import { TOILET_KIND } from "../../lib/labels";

type Toilet = Schemas["ToiletDto"];

export const qrSvg = (url: string) => renderSVG(url, { ecc: "M", border: 2 });

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Bilingual A5 sticker per toilet. */
function sticker(t: Toilet, logo: string) {
  return `<section class="sticker">
  <header><img src="${logo}" alt=""><span>Kato Report</span></header>
  <h1>Lapor kondisi kebersihan</h1>
  <p class="en">Report a cleanliness problem</p>
  <p class="floor">Lantai ${t.floor} <span>/ Floor ${t.floor}</span></p>
  <p class="place">${escapeHtml(t.building)} · Toilet ${TOILET_KIND[t.kind]} · ${escapeHtml(t.label)}</p>
  <div class="qr">${qrSvg(t.report_url)}</div>
  <p class="cta">Pindai untuk melapor <span>/ Scan to report</span></p>
  <footer>Kepedulian kecilmu, kenyamanan untuk semua.</footer>
</section>`;
}

const STYLES = `
@page { size: A5; margin: 0; }
* { box-sizing: border-box; margin: 0; }
body { font-family: "Inter", system-ui, "Segoe UI", Roboto, sans-serif; color: #111111; }
.sticker { width: 148mm; height: 209mm; padding: 14mm 12mm; display: flex; flex-direction: column; align-items: center; text-align: center; page-break-after: always; }
header { display: flex; align-items: center; gap: 3mm; font-weight: 700; font-size: 13pt; align-self: flex-start; }
header img { height: 11mm; }
h1 { margin-top: 12mm; font-size: 26pt; font-weight: 600; line-height: 1.1; letter-spacing: -0.03em; }
.en { color: #615d59; font-size: 13pt; margin-top: 2mm; }
.floor { margin-top: 7mm; font-size: 18pt; font-weight: 600; }
.floor span, .cta span { color: #615d59; font-weight: 500; }
.place { font-size: 11pt; color: #3b3a38; margin-top: 1mm; }
.qr { margin-top: 7mm; width: 78mm; height: 78mm; padding: 3mm; border: 0.3mm solid rgba(0,0,0,0.16); border-radius: 3mm; }
.qr svg { width: 100%; height: 100%; display: block; }
.cta { margin-top: 5mm; font-size: 14pt; font-weight: 600; }
footer { margin-top: auto; font-size: 10pt; color: #615d59; }
`;

const FONTS = "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap";

/** Prints the stickers from a hidden iframe so the admin page stays where it is. */
export function printStickers(toilets: Toilet[]) {
  const logo = `${location.origin}/logo-upi.svg`;
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0";
  frame.srcdoc = `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>QR toilet · Kato Report</title><link rel="stylesheet" href="${FONTS}"><style>${STYLES}</style></head>
<body>${toilets.map((t) => sticker(t, logo)).join("")}</body></html>`;
  frame.onload = async () => {
    const win = frame.contentWindow!;
    await win.document.fonts.ready;
    await Promise.all([...win.document.images].map((img) => img.decode().catch(() => {})));
    win.addEventListener("afterprint", () => frame.remove());
    win.focus();
    win.print();
  };
  document.querySelector("iframe[data-print-stickers]")?.remove();
  frame.dataset.printStickers = "";
  document.body.append(frame);
}
