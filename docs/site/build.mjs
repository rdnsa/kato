// Builds dokumentasi-kato.html (served at /docs), the PDFs, and the BPMN, SVG and PNG files. Run: node build.mjs
// Needs google-chrome and internet access (Mermaid and the Inter font are fetched at build time).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { bpmn } from "./diagram.mjs";
import { workbook } from "../../app/src/server/infrastructure/xlsx.ts";
import { chapters } from "./isi.mjs";
import { allCases } from "./testcase.mjs";

process.chdir(import.meta.dirname);
const tmp = mkdtempSync(join(tmpdir(), "kato-doc-"));
const chrome = (...args) => execFileSync("google-chrome", ["--headless=new", "--disable-gpu", `--user-data-dir=${tmp}/profile`, "--virtual-time-budget=30000", ...args], { maxBuffer: 1e8, stdio: ["ignore", "pipe", "ignore"] }).toString();
const page = (name, html) => { writeFileSync(join(tmp, name), html); return pathToFileURL(join(tmp, name)).href; };
const FONT = `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=block">`;

let body = chapters.map((c) => `<section id="${c.id}"><h2>${c.title}</h2>${c.body}</section>`).join("\n");

const blocks = [...body.matchAll(/<pre class="mermaid">([\s\S]*?)<\/pre>/g)];
const rendered = chrome("--dump-dom", page("mermaid.html", `<!doctype html><meta charset="utf-8">${FONT}<body style="font-family:Inter">teks<b>teks</b>
${blocks.map((b) => `<pre class="src">${b[1]}</pre>`).join("")}<div id="out"></div>
<script type="module">
import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.esm.min.mjs";
await document.fonts.ready;
mermaid.initialize({ startOnLoad: false, theme: "base", htmlLabels: false, fontFamily: "Inter, sans-serif",
  flowchart: { htmlLabels: false, useMaxWidth: false }, sequence: { useMaxWidth: false, mirrorActors: false }, class: { htmlLabels: false, useMaxWidth: false, hideEmptyMembersBox: true }, state: { useMaxWidth: false }, er: { useMaxWidth: false },
  themeVariables: { fontSize: "14px", primaryColor: "#e6f3fe", primaryBorderColor: "#0075de", primaryTextColor: "#111111", lineColor: "#555555", secondaryColor: "#f6f5f4", tertiaryColor: "#f6f5f4", noteBkgColor: "#fff8e5" } });
let i = 0;
for (const el of document.querySelectorAll(".src")) {
  const { svg } = await mermaid.render("m" + ++i, el.textContent);
  const d = document.createElement("div"); d.className = "done"; d.innerHTML = svg; document.getElementById("out").append(d);
}
</script>`));
const svgs = [...rendered.matchAll(/<div class="done">([\s\S]*?<\/svg>)<\/div>/g)].map((m) => m[1]);
if (svgs.length !== blocks.length) throw new Error(`Mermaid merender ${svgs.length} dari ${blocks.length} diagram`);
// In the PDF a wide figure gets a landscape page; its headings and intro must move with it.
body = body.replace(/((?:<h2>[^\n]*?<\/h2>\s*)?(?:<p>(?:(?!<\/p>)[\s\S])*<\/p>\s*)*<h3>[^<]*<\/h3>\s*(?:<p>(?:(?!<\/p>)[\s\S])*<\/p>\s*)*)(<figure class="wide">[\s\S]*?<\/figure>)/g, '<div class="lebar">$1$2</div>');
let n = 0;
body = body.replace(/<pre class="mermaid">[\s\S]*?<\/pre>/g, () => svgs[n++]);
// The figure caption also names the drawing for screen readers.
body = body.replace(/(<svg )((?:(?!<figcaption>)[\s\S])*<figcaption>)([^<]*)/g, (_, a, rest, cap) => (/^[^>]*aria-label=/.test(rest) ? a + rest + cap : `${a}aria-label="${cap.replace(/"/g, "&quot;")}" ${rest}${cap}`));
body = body.replace(/src="(img\/[\w-]+\.webp)"/g, (_, f) => `src="data:image/webp;base64,${readFileSync(f).toString("base64")}"`);

// Standalone SVGs need a namespace, a size and their own white background; Arial covers Word and Inkscape without Inter.
const standalone = (s) => {
  const [x, y, w, h] = s.match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number);
  const tag = s.match(/^<svg[^>]*>/)[0];
  const attrs = tag.slice(4, -1).replace(/ (xmlns|width|height)="[^"]*"/g, "").replace("system-ui", "Arial");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(w)}" height="${Math.ceil(h)}"${attrs}><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff"/>${s.slice(tag.length)}`;
};
// Screenshots at 2x so the PNGs stay sharp in Word and slides.
const png = (name, w, h, content) => {
  const file = `png/${name}.png`;
  chrome("--hide-scrollbars", "--force-device-scale-factor=2", `--window-size=${w},${h}`, `--screenshot=${file}`, page("png.html", `<!doctype html><meta charset="utf-8">${FONT}<style>body{margin:0}svg,img{display:block}</style>${content}`));
  const head = readFileSync(file);
  if (head.readUInt32BE(16) !== w * 2 || head.readUInt32BE(20) !== h * 2) throw new Error(`Ukuran ${file} salah`);
  return file;
};
for (const dir of ["bpmn", "svg", "png", "pdf"]) { rmSync(dir, { recursive: true, force: true }); mkdirSync(dir); }
for (const [name, d] of Object.entries(bpmn)) writeFileSync(`bpmn/${name}.bpmn`, d.xml);
const images = [];
const direct = (g, cls = "") => g.files.map(([kind, file]) => `<a class="${cls}" href="${file}" download aria-label="Unduh ${g.title}, ${kind}">${cls ? "" : "Unduh "}${kind}</a>`).join("");
// Opens the preview dialog; without JavaScript it opens the file in a new tab.
const view = (g, label, cls = "") => `<a class="lihat ${cls}" href="${g.thumb}" target="_blank" data-title="${g.title}" data-anchor="${g.anchor}" data-files="${g.files.flat().join("|")}"${label === "Lihat" ? ` aria-label="Lihat ${g.title}"` : ""}>${label}</a>`;
body = body.replace(/(<figure class="(?:wide)?")(><div class="scroll sheet">)(<svg[\s\S]*?<\/svg>)(<\/div><figcaption>Gambar (\d+)\. ([^.,:]+)[^<]*<\/figcaption>)/g, (_, figure, sheet, svg, close, no, title) => {
  const process = svg.match(/<marker id="a-([\w-]+)"/)?.[1];
  const isBpmn = process in bpmn;
  const file = isBpmn ? `bpmn/${process}.svg` : `svg/${no.padStart(2, "0")}-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, "")}.svg`;
  const alone = standalone(svg);
  writeFileSync(file, alone);
  const [, w, h] = alone.match(/width="(\d+)" height="(\d+)"/).map(Number);
  const image = png(file.match(/([^/]+)\.svg$/)[1], w, h, alone);
  const g = { title: close.match(/Gambar \d+\. (.+?)\.(?: |<)/)[1], anchor: `#gambar-${no}`, thumb: file, files: [["SVG", file], ["PNG", image], ...(isBpmn ? [["BPMN", `bpmn/${process}.bpmn`]] : [])] };
  images.push(g);
  return `${figure} id="gambar-${no}"${sheet}${svg}${close}<p class="unduh">${view(g, "Lihat")}${direct(g)}</p>`;
});
body = body.replace(/(<figure class="shot"><img src="([^"]+)" alt="([^"]+)"[^>]*>.*?<\/figcaption>)/g, (_, shot, src, alt) => {
  const image = png(`layar-${alt.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, 393, 780, `<img src="${src}" width="393" height="780">`);
  const g = { title: `Layar: ${alt}`, anchor: "#panduan", thumb: image, files: [["PNG", image]] };
  images.push(g);
  return `${shot}<p class="unduh">${view(g, "Lihat")}${direct(g)}</p>`;
});

const css = `
:root{--canvas:#f6f5f4;--page:#fff;--ink:#111;--muted:#615d59;--line:#e2dfdc;--primary:#005bab;--tint:#e6f3fe;--ok:#1d7a3e;--warn:#8a5000;--bad:#b8200c;color-scheme:light}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--canvas:#191919;--page:#222;--ink:#f1efed;--muted:#b3aeaa;--line:#3b3937;--primary:#7cbcf7;--tint:#1d3347;--ok:#7dd49b;--warn:#f0b860;--bad:#ff9585;color-scheme:dark}}
:root[data-theme=dark]{--canvas:#191919;--page:#222;--ink:#f1efed;--muted:#b3aeaa;--line:#3b3937;--primary:#7cbcf7;--tint:#1d3347;--ok:#7dd49b;--warn:#f0b860;--bad:#ff9585;color-scheme:dark}
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;background:var(--canvas);color:var(--ink);font:16px/1.6 Inter,system-ui,sans-serif}
header,main,footer{max-width:1180px;margin:auto;padding-inline:max(5vw,16px,env(safe-area-inset-left),env(safe-area-inset-right))}
header{padding-block:48px 28px}h1{font-size:clamp(30px,5vw,44px);line-height:1.15;letter-spacing:-.02em;margin:0 0 12px;text-wrap:balance}
header p{max-width:68ch;margin:0 0 8px;color:var(--muted)}
nav{position:sticky;top:env(safe-area-inset-top);z-index:2;background:var(--page);border-block:1px solid var(--line)}
nav div{max-width:1180px;margin:auto;display:flex;gap:4px;overflow-x:auto;padding-inline:max(5vw - 12px,4px)}
nav a{padding:12px;min-height:44px;white-space:nowrap;color:var(--ink);text-decoration:none;font-size:15px;font-weight:500}nav a:hover{color:var(--primary);text-decoration:underline}
a:focus-visible{outline:2px solid var(--primary);outline-offset:-2px}
section{padding-top:48px;scroll-margin-top:32px}h2{font-size:clamp(24px,3.5vw,32px);line-height:1.2;letter-spacing:-.015em;margin:0 0 16px;text-wrap:balance}
h3{font-size:20px;line-height:1.3;margin:36px 0 10px}h4{font-size:16px;margin:24px 0 8px}
p,li{max-width:72ch}p{margin:0 0 12px}ul,ol{margin:0 0 16px;padding-left:24px}li{margin-bottom:6px}
code{font:.9em ui-monospace,monospace;overflow-wrap:anywhere}.code{background:var(--page);border:1px solid var(--line);border-radius:12px;padding:16px;overflow-x:auto;font:14px/1.6 ui-monospace,monospace}
.scroll{overflow-x:auto;background:var(--page);border:1px solid var(--line);border-radius:12px;margin:12px 0 20px}
table{border-collapse:collapse;width:100%;min-width:560px;font-size:15px;line-height:1.5}th,td{text-align:left;vertical-align:top;padding:10px 14px;border-bottom:1px solid var(--line)}tr:last-child td{border-bottom:0}th{font-weight:600;background:var(--tint)}td:first-child{font-weight:500}
.id{white-space:nowrap}.st{font-weight:600;white-space:nowrap}.ok{color:var(--ok)}.warn{color:var(--warn)}.bad{color:var(--bad)}
.unduh{display:flex;flex-wrap:wrap;gap:0 20px;max-width:none;margin:0}.unduh a,.judul{display:inline-flex;align-items:center;min-height:44px;color:var(--primary);font-size:15px;font-weight:500}#unduhan table{min-width:0}#unduhan td{vertical-align:middle;padding-block:4px}.berkas img{flex:none;width:120px;height:72px;object-fit:contain;background:#fff;border:1px solid var(--line);border-radius:6px;margin:6px 14px 6px 0}.berkas td:nth-child(n+2){width:1%;white-space:nowrap}.berkas th{white-space:nowrap}
.langsung{display:flex;gap:8px}.tombol{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 16px;border:1px solid var(--line);border-radius:8px;background:var(--page);color:var(--ink);font:500 15px/1.2 Inter,system-ui,sans-serif;text-decoration:none;cursor:pointer}.tombol:hover{border-color:var(--primary)}.tombol[hidden]{display:none}.tombol:focus-visible{outline:2px solid var(--primary);outline-offset:2px}.utama{background:#0069c8;border-color:#0069c8;color:#fff}
dialog{width:min(1200px,calc(100vw - 24px));height:calc(100dvh - 24px);max-width:none;max-height:none;padding:0;border:1px solid var(--line);border-radius:12px;background:var(--page);color:var(--ink)}dialog[open]{display:flex;flex-direction:column}dialog::backdrop{background:rgb(0 0 0/.6)}html:has(dialog[open]){overflow:hidden}
.atas,.bawah{display:flex;align-items:center;gap:8px;padding:12px 16px}.atas{justify-content:space-between}.atas h2{font-size:18px;margin:0}.bawah{flex-wrap:wrap}#unduh{display:flex;flex-wrap:wrap;gap:8px;margin-left:auto}
.isi{flex:1;min-height:0;overflow:auto;background:#fff;color:#111;border-block:1px solid var(--line)}.isi img{display:block;width:100%;height:100%;object-fit:contain}.isi.besar img{width:auto;height:auto;max-width:none;margin:auto}.isi iframe{display:block;width:100%;height:100%;border:0}.isi p{padding:24px 16px}
figure{scroll-margin-top:64px}
.kasus table{min-width:1120px;font-size:14px}.kasus small{display:block;font-size:13px;font-weight:400;color:var(--muted)}.kasus ol{margin:0;padding-left:18px}.kasus li{margin:0}.kasus td{padding:10px}
.two{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:0 32px}
figure{margin:16px 0 28px}figcaption{font-size:14px;color:var(--muted);max-width:80ch}.sheet{background:#fff;color:#111;padding:16px;margin:0 0 8px}.sheet svg{display:block;margin:auto;max-width:100%;height:auto}.sheet:has(svg[viewBox]) svg{min-width:min(100%,900px)}figure:has(#a-to-be-lengkap) .sheet svg{width:2490px;max-width:none}
.shots{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:20px;margin:20px 0}.shot{margin:0}.shot img{width:100%;max-width:280px;height:auto;border:1px solid var(--line);border-radius:12px;display:block;margin-bottom:8px}
.uat td:nth-child(n+5){min-width:90px}footer{padding-block:40px;color:var(--muted);font-size:14px}
@media(max-width:700px){.berkas thead{display:none}.berkas,.berkas tbody{display:block}.berkas tr{display:flex;flex-wrap:wrap;gap:0 8px;padding:8px 12px;border-bottom:1px solid var(--line)}#unduhan .berkas td{border:0;padding:4px 0}#unduhan .berkas td:nth-child(n+2){width:auto}.berkas td:first-child{flex:0 0 100%}.berkas .tombol{padding:0 12px}.berkas .judul:has(img){flex-direction:column;align-items:flex-start;padding-bottom:8px}.berkas img{margin-bottom:4px}#unduh{margin-left:0}.sheet svg{max-width:none!important}.wide .sheet svg{width:1000px}.shots{grid-template-columns:1fr 1fr;gap:16px}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
@page{size:A4;margin:16mm 14mm}@page lebar{size:A4 landscape;margin:12mm}@page besar{size:A3 landscape;margin:12mm}
@media print{.unduh,#unduhan{display:none}body{background:#fff;font-size:10.5pt}nav{position:static;border:0}nav div{flex-direction:column;padding:0}nav a{padding:3px 0;min-height:0}header,main,footer{max-width:none;padding-inline:0}section{break-before:page;padding-top:0}
h2,h3,h4{break-after:avoid}tr,figure,.shot{break-inside:avoid}thead{display:table-header-group}table{min-width:0;font-size:9pt}th,td{padding:5px 7px}.scroll{overflow:visible;border-radius:0}.uat td{height:42px}
figure.wide,.lebar{page:lebar;margin:0}#testcase{page:lebar}.kasus table{min-width:0;font-size:8.5pt}.kasus small{font-size:8pt}.kasus td{padding:4px 6px}.lebar h3{margin-top:0}figure.wide .sheet{border:0;padding:0}figure.wide .sheet svg{width:100%;max-height:160mm;min-width:0!important}.lebar figure.wide .sheet svg{max-height:150mm}.lebar:has(h2) figure.wide .sheet svg{max-height:125mm}figure:not(.wide) .sheet svg{max-height:215mm;width:auto;min-width:0!important}.lebar:has(#a-to-be-lengkap),.lebar:has(#a-to-be-lengkap) figure{page:besar}.lebar:has(#a-to-be-lengkap) figure.wide .sheet svg{width:100%!important;max-height:none}.shots{grid-template-columns:repeat(4,1fr);gap:10px}}
`;
const pdfs = [["Dokumentasi lengkap", "dokumentasi-kato.pdf", "#prd"], ...chapters.map((c, i) => [c.title, `pdf/${i + 1}-${c.id}.pdf`, `#${c.id}`])];
const EXCEL = "pdf/8-testcase.xlsx";
const size = (file) => `${(statSync(file).size / 1e6).toFixed(1).replace(".", ",")} MB`;
const rows = (list, label) => `<div class="scroll"><table class="berkas"><thead><tr><th>${label}</th><th>Pratinjau</th><th>Unduh langsung</th></tr></thead><tbody>${list
  .map((g) => `<tr><td>${view(g, `${g.thumb.endsWith(".pdf") ? "" : `<img src="${g.thumb}" alt="" width="120" height="72" loading="lazy">`}${g.title}`, "judul")}</td><td>${view(g, "Lihat", "tombol")}</td><td><div class="langsung">${direct(g, "tombol")}</div></td></tr>`)
  .join("")}</tbody></table></div>`;
const downloads = () => `<section id="unduhan"><h2>Lihat dan unduh</h2><p>Tekan Lihat untuk membuka pratinjau, atau tekan nama format (misalnya PDF) untuk langsung mengunduh.</p><h3>Dokumen</h3>${rows(pdfs.map(([title, file, anchor]) => ({ title, anchor, thumb: file, files: [[`PDF (${size(file)})`, file], ...(anchor === "#testcase" ? [["Excel", EXCEL]] : [])] })), "Dokumen")}<h3>Gambar</h3><p>Pilih PNG untuk Word dan PowerPoint, SVG untuk Figma dan cetak besar, atau BPMN untuk mengedit alurnya di bpmn.io.</p>${rows(images, "Gambar")}</section>
<dialog id="pratinjau" aria-labelledby="pratinjau-judul"><div class="atas"><h2 id="pratinjau-judul"></h2><button type="button" class="tombol" id="tutup">Tutup</button></div><div class="isi" tabindex="0" aria-label="Isi pratinjau"></div><div class="bawah"><button type="button" class="tombol" id="zoom">Perbesar</button><a class="tombol" id="baca">Baca di halaman</a><span id="unduh"></span></div></dialog>
<script>
const dialog = document.getElementById("pratinjau"), isi = dialog.querySelector(".isi"), zoom = document.getElementById("zoom"), baca = document.getElementById("baca");
document.addEventListener("click", (event) => {
  const link = event.target.closest("a.lihat");
  if (!link || event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  const { title, anchor, files } = link.dataset, href = link.getAttribute("href"), pdf = href.endsWith(".pdf");
  document.getElementById("pratinjau-judul").textContent = title;
  // In a frame, Android downloads a PDF and iPhone shows only its first page.
  const view = document.createElement(!pdf ? "img" : navigator.pdfViewerEnabled && !matchMedia("(pointer: coarse)").matches ? "iframe" : "p");
  if (view.tagName === "P") view.textContent = "PDF tidak dapat ditampilkan di jendela ini pada perangkat Anda. Tekan Baca di halaman untuk melihat isi yang sama, atau unduh PDF-nya.";
  else { view.src = href; view[pdf ? "title" : "alt"] = title; }
  isi.replaceChildren(view);
  isi.classList.remove("besar");
  zoom.hidden = pdf; zoom.textContent = "Perbesar";
  baca.href = anchor;
  const parts = files.split("|"), buttons = [];
  for (let i = 0; i < parts.length; i += 2) {
    const a = document.createElement("a");
    a.className = "tombol utama"; a.href = parts[i + 1]; a.download = ""; a.textContent = "Unduh " + parts[i];
    buttons.push(a);
  }
  document.getElementById("unduh").replaceChildren(...buttons);
  dialog.showModal();
});
zoom.onclick = () => { zoom.textContent = isi.classList.toggle("besar") ? "Paskan ke layar" : "Perbesar"; };
baca.onclick = document.getElementById("tutup").onclick = () => dialog.close();
dialog.onclick = (event) => { if (event.target === dialog) dialog.close(); };
dialog.onclose = () => isi.replaceChildren();
</script>`;
const html = (top = "", content = body) => `<title>Dokumentasi KATO</title>
<meta name="claude:search" content="Dokumentasi KATO: PRD, BPMN, DFD, UML, teknis, panduan, pengujian, test case">
<meta name="claude:viewport-fit-sides" content="cover">
${FONT}
<style>${css}</style>
<header><h1>Dokumentasi KATO</h1><p>Sistem pelaporan kebersihan toilet UPI Kampus Tasikmalaya. Dokumen ini memuat kebutuhan produk, proses bisnis, rancangan, panduan pemakaian, hasil pengujian, dan test case.</p><p>Versi 1.0, 10 Desember 2026. Disusun dari proposal Kelompok 5 dan sistem yang sudah berjalan.</p></header>
<nav aria-label="Daftar bab"><div>${top && '<a href="#unduhan">Unduhan</a>'}${chapters.map((c) => `<a href="#${c.id}">${c.title.split(" ")[0]} ${c.short}</a>`).join("")}</div></nav>
<main>${top}${content}</main>
<footer>Dokumentasi KATO versi 1.0</footer>`;
const full = (h) => `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="/favicon.svg" type="image/svg+xml">\n${h.replace("<header>", "</head><body><header>")}</body></html>`;

const print = full(html()).replace('<html lang="id">', '<html lang="id" data-theme="light">');
chrome("--no-pdf-header-footer", "--print-to-pdf=dokumentasi-kato.pdf", page("print.html", print));
chapters.forEach((c, i) => chrome("--no-pdf-header-footer", `--print-to-pdf=${pdfs[i + 1][1]}`, page("print.html", print.replace("<title>Dokumentasi KATO", `<title>KATO: ${c.title}`).replace("</style>", `@media print{header,nav,footer,section:not(#${c.id}){display:none}section{break-before:auto}}</style>`))));
// The last two columns are for whoever runs the manual cases.
writeFileSync(EXCEL, workbook([{
  name: "Test case",
  wrap: true,
  headers: ["ID", "Modul", "Terkait", "Skenario", "Kondisi awal", "Langkah", "Data uji", "Hasil yang diharapkan", "Hasil aktual", "Status", "Metode", "Penguji", "Tanggal uji"],
  rows: allCases.map((c) => [c.id, c.module, c.req, c.scenario, c.before, c.steps.map((s, i) => `${i + 1}. ${s}`).join("\n"), c.data, c.expected, c.actual, c.status, c.method, "", ""]),
}]));
const site = full(html(downloads()));
writeFileSync("dokumentasi-kato.html", site);
// The Artifact host adds its own document skeleton and cannot serve the download files.
if (process.argv[2]) writeFileSync(process.argv[2], html("", body.replace(/<p class="unduh">.*?<\/p>/g, "")));
for (const [, f] of site.matchAll(/["|]((?:bpmn|svg|png|pdf)\/[^"|]+)/g)) if (!existsSync(f)) throw new Error(`Berkas unduhan tidak ada: ${f}`);
rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
console.log(`HTML ${Math.round(site.length / 1024)} KB, ${svgs.length} diagram Mermaid, ${Object.keys(bpmn).length} file BPMN`);
