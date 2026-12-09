import { renderSVG } from "uqr";
import type { Schemas } from "../../api/client";
import { TOILET_KIND } from "../../lib/labels";

type Toilet = Schemas["ToiletDto"];

export const qrSvg = (url: string) => renderSVG(url, { ecc: "M", border: 2 });

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Bilingual A5 sticker per toilet, following the KaTo poster frame in Figma. */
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
body { font-family: "SF Pro Display", -apple-system, system-ui, "Segoe UI", Roboto, sans-serif; color: #0b0b0c; }
.sticker { width: 148mm; height: 209mm; padding: 14mm 12mm; display: flex; flex-direction: column; align-items: center; text-align: center; page-break-after: always; }
header { display: flex; align-items: center; gap: 3mm; font-weight: 700; font-size: 13pt; align-self: flex-start; }
header img { height: 11mm; }
h1 { margin-top: 12mm; font-size: 26pt; line-height: 1.1; letter-spacing: -0.02em; }
.en { color: #6b6b73; font-size: 13pt; margin-top: 2mm; }
.floor { margin-top: 7mm; font-size: 18pt; font-weight: 700; }
.floor span, .cta span { color: #6b6b73; font-weight: 500; }
.place { font-size: 11pt; color: #3a3a3d; margin-top: 1mm; }
.qr { margin-top: 7mm; width: 78mm; height: 78mm; }
.qr svg { width: 100%; height: 100%; display: block; }
.cta { margin-top: 5mm; font-size: 14pt; font-weight: 700; }
footer { margin-top: auto; font-size: 10pt; color: #6b6b73; }
`;

/** Opens the stickers in a new tab and starts the print dialog there. */
export function printStickers(toilets: Toilet[]) {
  const logo = `${location.origin}/logo-upi.svg`;
  const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>QR toilet · Kato Report</title><style>${STYLES}</style></head>
<body>${toilets.map((t) => sticker(t, logo)).join("")}<script>addEventListener("load",()=>print())</script></body></html>`;
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  window.open(url, "_blank");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
