// BPMN, DFD and use case diagrams. Each BPMN model yields both the SVG in the document and a .bpmn file.
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function wrap(text, max) {
  const lines = [""];
  for (const word of text.split(" ")) {
    const last = lines.at(-1);
    if (last && `${last} ${word}`.length > max) lines.push(word);
    else lines[lines.length - 1] = last ? `${last} ${word}` : word;
  }
  return lines;
}

const label = (x, y, lines, { anchor = "middle", size = 12, weight = 400, halo = false, fill = "#111" } = {}) =>
  lines
    .map((l, i) => `<text x="${x}" y="${y + i * (size + 3)}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}" fill="${fill}"${halo ? ' paint-order="stroke" stroke="#fff" stroke-width="5"' : ""}>${esc(l)}</text>`)
    .join("");

const svg = (w, h, title, body, id) =>
  `<svg viewBox="0 0 ${w} ${h}" width="${w}" role="img" aria-label="${esc(title)}" font-family="Inter, system-ui, sans-serif"><defs><marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#333"/></marker><marker id="${id}o" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" orient="auto"><path d="M1 1L9 5L1 9" fill="none" stroke="#333"/></marker></defs><rect width="${w}" height="${h}" fill="#fff"/>${body}</svg>`;

// BPMN ------------------------------------------------------------------------------------

const TW = 130;
const TH = 64;
const HEAD = 36;
const half = (n) => (n.t === "gw" ? [25, 25] : n.t === "task" || n.t === "service" || n.t === "user" ? [TW / 2, TH / 2] : [18, 18]);
const port = (n, side) => {
  const [w, h] = half(n);
  return { l: [n.x - w, n.y], r: [n.x + w, n.y], t: [n.x, n.y - h], b: [n.x, n.y + h] }[side];
};

function route(a, b, { s = "r", e = "l", via } = {}) {
  const p = port(a, s);
  const q = port(b, e);
  const horizontal = (d) => d === "l" || d === "r";
  if (horizontal(s) && horizontal(e)) {
    if (p[1] === q[1] && via === undefined) return [p, q];
    const x = via ?? (p[0] + q[0]) / 2;
    return [p, [x, p[1]], [x, q[1]], q];
  }
  if (!horizontal(s) && !horizontal(e)) {
    if (p[0] === q[0] && via === undefined) return [p, q];
    const y = via ?? (p[1] + q[1]) / 2;
    return [p, [p[0], y], [q[0], y], q];
  }
  return [p, horizontal(s) ? [q[0], p[1]] : [p[0], q[1]], q];
}

function model({ id, name, w, lanes, nodes, edges }) {
  let y = 0;
  const placed = lanes.map(([laneName, h]) => ({ laneName, h, y: (y += h) - h }));
  const byId = new Map(nodes.map(([nid, t, x, ny, text, o = {}]) => [nid, { id: nid, t, x, y: ny, text, ...o }]));
  const flows = edges.map(([from, to, o = {}], i) => ({ id: `f${i}`, from, to, o, points: route(byId.get(from), byId.get(to), o) }));
  return { id, name, w, h: y, lanes: placed, nodes: [...byId.values()], flows };
}

function bpmnSvg(m) {
  const ar = `a-${m.id}`;
  let out = "";
  m.lanes.forEach((l, i) => {
    out += `<rect x="0.5" y="${l.y + 0.5}" width="${m.w - 1}" height="${l.h - 1}" fill="${i % 2 ? "#fafafa" : "#fff"}" stroke="#777"/><rect x="0.5" y="${l.y + 0.5}" width="${HEAD}" height="${l.h - 1}" fill="#eef4fa" stroke="#777"/>`;
    out += `<text transform="translate(${HEAD / 2 + 5} ${l.y + l.h / 2}) rotate(-90)" text-anchor="middle" font-size="13" font-weight="600" fill="#111">${esc(l.laneName)}</text>`;
  });
  for (const f of m.flows) out += `<polyline points="${f.points.map((p) => p.join(",")).join(" ")}" fill="none" stroke="#333" stroke-width="1.3" marker-end="url(#${ar})"/>`;
  for (const n of m.nodes) {
    const { x, y, t } = n;
    if (t === "gw") {
      out += `<path d="M${x} ${y - 25}L${x + 25} ${y}L${x} ${y + 25}L${x - 25} ${y}z" fill="#fff8e5" stroke="#8a5a00" stroke-width="1.4"/><path d="M${x - 7} ${y - 7}L${x + 7} ${y + 7}M${x + 7} ${y - 7}L${x - 7} ${y + 7}" stroke="#8a5a00" stroke-width="2.4"/>`;
      const lines = wrap(n.text, 16);
      const [dx, dy, anchor] = n.lp ?? [0, -32 - (lines.length - 1) * 15, "middle"];
      out += label(x + dx, y + dy, lines, { anchor, weight: 600, halo: true });
    } else if (half(n)[0] === TW / 2) {
      const lines = wrap(n.text, 19);
      const auto = t === "service";
      out += `<rect x="${x - TW / 2}" y="${y - TH / 2}" width="${TW}" height="${TH}" rx="9" fill="${auto ? "#e6f3fe" : "#fff"}" stroke="${auto ? "#005bab" : "#333"}" stroke-width="1.3"/>`;
      out += label(x, y + 4 - ((lines.length - 1) * 15) / 2, lines);
    } else {
      const end = t.startsWith("end");
      out += `<circle cx="${x}" cy="${y}" r="18" fill="#fff" stroke="${end ? "#b3200d" : t === "error" ? "#8a5a00" : "#1d7a3e"}" stroke-width="${end ? 3.4 : 1.6}"/>`;
      if (t === "error") out += `<circle cx="${x}" cy="${y}" r="14.5" fill="none" stroke="#8a5a00"/><path d="M${x - 7} ${y + 6}L${x - 2} ${y - 6}L${x + 2} ${y + 2}L${x + 7} ${y - 6}L${x + 3} ${y + 7}L${x - 2} ${y}z" fill="none" stroke="#8a5a00"/>`;
      if (t === "timer") out += `<circle cx="${x}" cy="${y}" r="11" fill="none" stroke="#1d7a3e"/><path d="M${x} ${y - 8}V${y}H${x + 6}" fill="none" stroke="#1d7a3e" stroke-width="1.4"/>`;
      if (t === "msg" || t === "endmsg") out += `<path d="M${x - 9} ${y - 6}h18v12h-18zl9 7l9-7" fill="${end ? "#b3200d" : "#fff"}" stroke="${end ? "#fff" : "#1d7a3e"}"/>`;
      const [dx, dy, anchor] = n.lp ?? [0, 33, "middle"];
      out += label(x + dx, y + dy, wrap(n.text, n.lw ?? 18), { anchor, halo: true });
    }
  }
  for (const f of m.flows) {
    if (!f.o.label) continue;
    const [p] = f.points;
    const s = f.o.s ?? "r";
    const at = f.o.at ?? { r: [p[0] + 6, p[1] - 6, "start"], l: [p[0] - 6, p[1] - 6, "end"], b: [p[0] + 7, p[1] + 16, "start"], t: [p[0] + 7, p[1] - 8, "start"] }[s];
    out += label(at[0], at[1], wrap(f.o.label, 22), { anchor: at[2] ?? "start", halo: true, fill: "#005bab", weight: 600 });
  }
  return svg(m.w, m.h, m.name, out, ar);
}

function bpmnXml(m) {
  const tag = { start: "startEvent", msg: "startEvent", timer: "startEvent", end: "endEvent", endmsg: "endEvent", error: "boundaryEvent", gw: "exclusiveGateway", task: "manualTask", user: "userTask", service: "serviceTask" };
  const def = { msg: "<messageEventDefinition/>", endmsg: "<messageEventDefinition/>", timer: "<timerEventDefinition/>", error: "<errorEventDefinition/>" };
  const laneOf = (n) => m.lanes.findIndex((l) => n.y >= l.y && n.y < l.y + l.h);
  const bounds = (x, y, w, h) => `<dc:Bounds x="${x}" y="${y}" width="${w}" height="${h}"/>`;
  const refs = (n) =>
    m.flows.filter((f) => f.to === n.id).map((f) => `<incoming>${f.id}</incoming>`).join("") + m.flows.filter((f) => f.from === n.id).map((f) => `<outgoing>${f.id}</outgoing>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="defs_${m.id}" targetNamespace="http://kato.local/bpmn">
<collaboration id="collab"><participant id="pool" name="${esc(m.name)}" processRef="process"/></collaboration>
<process id="process" isExecutable="false">
<laneSet id="lanes">${m.lanes.map((l, i) => `<lane id="lane${i}" name="${esc(l.laneName)}">${m.nodes.filter((n) => laneOf(n) === i).map((n) => `<flowNodeRef>${n.id}</flowNodeRef>`).join("")}</lane>`).join("")}</laneSet>
${m.nodes.map((n) => `<${tag[n.t]} id="${n.id}" name="${esc(n.text)}"${n.on ? ` attachedToRef="${n.on}"` : ""}>${refs(n)}${def[n.t] ?? ""}</${tag[n.t]}>`).join("\n")}
${m.flows.map((f) => `<sequenceFlow id="${f.id}" sourceRef="${f.from}" targetRef="${f.to}"${f.o.label ? ` name="${esc(f.o.label)}"` : ""}/>`).join("\n")}
</process>
<bpmndi:BPMNDiagram id="diagram"><bpmndi:BPMNPlane id="plane" bpmnElement="collab">
<bpmndi:BPMNShape id="pool_di" bpmnElement="pool" isHorizontal="true">${bounds(-30, 0, m.w + 30, m.h)}</bpmndi:BPMNShape>
${m.lanes.map((l, i) => `<bpmndi:BPMNShape id="lane${i}_di" bpmnElement="lane${i}" isHorizontal="true">${bounds(0, l.y, m.w, l.h)}</bpmndi:BPMNShape>`).join("\n")}
${m.nodes.map((n) => { const [w, h] = half(n); return `<bpmndi:BPMNShape id="${n.id}_di" bpmnElement="${n.id}"${n.t === "gw" ? ' isMarkerVisible="true"' : ""}>${bounds(n.x - w, n.y - h, w * 2, h * 2)}</bpmndi:BPMNShape>`; }).join("\n")}
${m.flows.map((f) => `<bpmndi:BPMNEdge id="${f.id}_di" bpmnElement="${f.id}">${f.points.map(([x, y]) => `<di:waypoint x="${x}" y="${y}"/>`).join("")}</bpmndi:BPMNEdge>`).join("\n")}
</bpmndi:BPMNPlane></bpmndi:BPMNDiagram></definitions>
`;
}

const models = [
  model({
    id: "as-is", name: "Proses kebersihan toilet saat ini (as-is)", w: 960,
    lanes: [["Pengguna toilet", 130], ["Petugas", 130], ["Manajemen", 310]],
    nodes: [
      ["p0", "start", 85, 60, "Mulai"], ["p1", "task", 210, 60, "Memakai toilet"], ["p2", "task", 380, 60, "Menemukan toilet kotor atau rusak"],
      ["p3", "task", 550, 60, "Tidak tahu harus melapor ke siapa"], ["p4", "task", 720, 60, "Membiarkan kondisi toilet"], ["p5", "end", 870, 60, "Tidak tercatat"],
      ["c0", "timer", 85, 190, "3 kali sehari"], ["c1", "task", 210, 190, "Membersihkan toilet sesuai jadwal"], ["c2", "task", 380, 190, "Mengisi checklist kertas"], ["c3", "task", 550, 190, "Mengumpulkan checklist"],
      ["m1", "task", 550, 315, "Merekap checklist setiap bulan"], ["m2", "task", 720, 315, "Mengevaluasi kinerja dari rekap"], ["m3", "end", 870, 315, "Selesai"],
      ["r0", "start", 85, 430, "Inisiatif manajemen", { lw: 10 }], ["r1", "task", 210, 430, "Mengecek toilet secara acak"], ["r2", "gw", 380, 430, "Bersih?"],
      ["r3", "task", 550, 430, "Menegur petugas secara lisan"], ["r4", "end", 720, 430, "Teguran tidak tercatat"], ["r5", "end", 380, 515, "Selesai"],
    ],
    edges: [["p0", "p1"], ["p1", "p2"], ["p2", "p3"], ["p3", "p4"], ["p4", "p5"], ["c0", "c1"], ["c1", "c2"], ["c2", "c3"], ["c3", "m1", { s: "b", e: "t" }], ["m1", "m2"], ["m2", "m3"],
      ["r0", "r1"], ["r1", "r2"], ["r2", "r3", { label: "Tidak" }], ["r3", "r4"], ["r2", "r5", { s: "b", e: "t", label: "Ya" }]],
  }),
  model({
    id: "to-be-lengkap", name: "Proses KATO secara keseluruhan (to-be)", w: 2490,
    lanes: [["Pelapor", 160], ["Petugas", 160], ["Sistem KATO", 460], ["Supervisor", 290]],
    nodes: [
      ["s", "start", 85, 85, "Menemukan masalah", { lw: 10 }], ["a1", "user", 210, 85, "Memindai QR atau memilih lokasi toilet"], ["a2", "user", 380, 85, "Menulis keluhan dan mengambil foto"],
      ["g1", "gw", 380, 420, "Lengkap?", { lp: [0, 42, "middle"] }], ["b1", "service", 550, 420, "Membuat tiket dan nomor laporan"], ["b2", "service", 720, 420, "AI menilai laporan"],
      ["x1", "error", 720, 388, "AI gagal 3 kali", { on: "b2", lp: [-24, -16, "end"], lw: 10 }], ["g2", "gw", 880, 420, "Hasil?", { lp: [-30, -26, "middle"] }],
      ["a3", "user", 880, 85, "Melihat alasan penolakan"], ["e1", "end", 1030, 85, "Ditolak"], ["b3", "service", 880, 560, "Menautkan ke tiket induk"], ["e2", "end", 880, 660, "Duplikat"],
      ["b4", "service", 1040, 420, "Menyimpan kategori dan saran tugas"], ["g3", "gw", 1040, 560, "Ada petugas terhubung?", { lp: [10, -52, "start"] }], ["b5", "service", 1190, 560, "Memilih petugas dengan tugas paling sedikit"],
      ["c1", "service", 1360, 420, "Mengirim tugas via Telegram"], ["x2", "error", 1405, 452, "Gagal terkirim", { on: "c1", lp: [24, 26, "start"], lw: 8 }], ["p1", "user", 1360, 250, "Menerima pesan tugas"], ["g4", "gw", 1530, 250, "Respons dalam 10 menit?"],
      ["c2", "service", 1530, 560, "Mengirim eskalasi ke supervisor"], ["v1", "user", 1690, 880, "Memilih petugas yang sama atau pengganti"],
      ["c3", "service", 1690, 420, "Mencatat waktu mulai, mengirim tautan bukti"], ["p2", "task", 1840, 250, "Membersihkan toilet"], ["p3", "user", 2000, 250, "Mengambil foto bukti dengan kamera"], ["g5", "gw", 2150, 250, "Foto sudah baik?", { lp: [34, -14, "start"] }],
      ["c4", "service", 2150, 420, "Memeriksa foto bukti"], ["g6", "gw", 2280, 420, "Foto baru?"], ["c5", "service", 2410, 420, "Menyimpan bukti, status Selesai"], ["e3", "end", 2410, 560, "Tiket selesai"],
      ["t", "timer", 1860, 660, "Tanggal 1, 07.00 WIB", { lw: 12 }], ["r1", "service", 2000, 660, "Menyusun rekap bulan lalu dan file Excel"], ["r2", "service", 2170, 660, "Mengirim email ke setiap supervisor"], ["v2", "user", 2170, 880, "Menerima email rekap"], ["e4", "end", 2320, 880, "Selesai"],
      ["d", "start", 85, 925, "Perlu memantau", { lw: 10 }], ["v3", "user", 230, 925, "Masuk ke dashboard"], ["g7", "gw", 400, 925, "Pilih aktivitas", { lp: [-8, -34, "end"] }],
      ["v4", "user", 620, 840, "Memantau tiket dan menugaskan ulang"], ["v5", "user", 620, 925, "Membuat rekap dan mengunduh Excel"], ["v6", "user", 620, 1010, "Mengelola petugas, toilet, QR, aturan"], ["e5", "end", 830, 925, "Selesai", { lp: [26, 4, "start"] }],
    ],
    edges: [["s", "a1"], ["a1", "a2"], ["a2", "g1", { s: "b", e: "t" }], ["g1", "a2", { s: "l", e: "l", via: 295, label: "Belum" }], ["g1", "b1", { label: "Ya" }], ["b1", "b2"], ["b2", "g2"], ["x1", "b4", { s: "t", e: "t", via: 350, label: "Diterima tanpa AI", at: [900, 342, "start"] }],
      ["g2", "a3", { s: "t", e: "b", label: "Tidak sesuai" }], ["a3", "e1"], ["g2", "b3", { s: "b", e: "t", label: "Duplikat" }], ["b3", "e2", { s: "b", e: "t" }], ["g2", "b4", { label: "Valid" }], ["b4", "g3", { s: "b", e: "t" }],
      ["g3", "c2", { s: "b", e: "b", via: 735, label: "Tidak" }], ["g3", "b5", { label: "Ya" }], ["b5", "c1"], ["c1", "p1", { s: "t", e: "b" }], ["p1", "g4"], ["x2", "c2", { s: "b", e: "l" }],
      ["g4", "c3", { s: "r", e: "t", label: "Saya Kerjakan" }], ["g4", "c2", { s: "b", e: "t", label: "Tidak Bisa, atau tidak ada respons" }], ["c2", "v1", { s: "r", e: "t" }], ["v1", "c1", { s: "l", e: "b", label: "Tugaskan ulang" }],
      ["c3", "p2", { s: "r", e: "b" }], ["p2", "p3"], ["p3", "g5"], ["g5", "p3", { s: "t", e: "t", via: 188, label: "Foto ulang", at: [2075, 182, "middle"] }], ["g5", "c4", { s: "b", e: "t", label: "Kirim foto" }], ["c4", "g6"],
      ["g6", "p3", { s: "b", e: "b", via: 520, label: "Tidak, foto lama", at: [2120, 513, "middle"] }], ["g6", "c5", { label: "Ya" }], ["c5", "e3", { s: "b", e: "t" }], ["t", "r1"], ["r1", "r2"], ["r2", "v2", { s: "b", e: "t" }], ["v2", "e4"],
      ["d", "v3"], ["v3", "g7"], ["g7", "v4", { s: "t", e: "l", label: "Tiket", at: [410, 833, "start"] }], ["g7", "v5", { label: "Rekap" }], ["g7", "v6", { s: "b", e: "l", label: "Data", at: [410, 1003, "start"] }], ["v4", "e5", { s: "r", e: "t" }], ["v5", "e5"], ["v6", "e5", { s: "r", e: "b" }]],
  }),
  model({
    id: "to-be-1-pelaporan", name: "To-be 1: pelaporan dan validasi", w: 1250,
    lanes: [["Pelapor", 160], ["Sistem KATO", 410]],
    nodes: [
      ["s", "start", 85, 85, "Menemukan masalah", { lw: 10 }], ["a1", "user", 210, 85, "Memindai QR atau memilih lokasi toilet"], ["a2", "user", 380, 85, "Menulis keluhan dan mengambil foto"],
      ["g1", "gw", 380, 245, "Lengkap?", { lp: [0, 42, "middle"] }], ["b1", "service", 550, 245, "Membuat tiket dan nomor laporan"], ["b2", "service", 720, 245, "AI menilai laporan"],
      ["x", "error", 720, 213, "AI gagal 3 kali", { on: "b2", lp: [-24, -16, "end"], lw: 10 }],
      ["g2", "gw", 880, 245, "Hasil?", { lp: [-30, -26, "middle"] }], ["a3", "user", 880, 85, "Melihat alasan penolakan"], ["e1", "end", 1030, 85, "Ditolak"],
      ["b3", "service", 880, 375, "Menautkan ke tiket induk"], ["e2", "end", 880, 480, "Duplikat"],
      ["b4", "service", 1040, 245, "Menyimpan kategori dan saran tugas"], ["g3", "gw", 1040, 375, "Ada petugas terhubung?", { lp: [10, -52, "start"] }], ["e3", "endmsg", 1040, 480, "Eskalasi (ke to-be 2)", { lw: 14 }],
      ["b5", "service", 1175, 375, "Memilih petugas dengan tugas paling sedikit"], ["e5", "endmsg", 1175, 480, "Tugas siap (ke to-be 2)", { lw: 14 }],
    ],
    edges: [["s", "a1"], ["a1", "a2"], ["a2", "g1", { s: "b", e: "t" }], ["g1", "a2", { s: "l", e: "l", via: 295, label: "Belum" }], ["g1", "b1", { label: "Ya" }], ["b1", "b2"], ["x", "b4", { s: "t", e: "t", via: 180, label: "Diterima tanpa AI", at: [900, 172, "start"] }], ["b2", "g2"],
      ["g2", "a3", { s: "t", e: "b", label: "Tidak sesuai" }], ["a3", "e1"], ["g2", "b3", { s: "b", e: "t", label: "Duplikat" }], ["b3", "e2", { s: "b", e: "t" }], ["g2", "b4", { label: "Valid" }], ["b4", "g3", { s: "b", e: "t" }],
      ["g3", "e3", { s: "b", e: "t", label: "Tidak" }], ["g3", "b5", { label: "Ya" }], ["b5", "e5", { s: "b", e: "t" }]],
  }),
  model({
    id: "to-be-2-penanganan", name: "To-be 2: penugasan, eskalasi, dan penyelesaian", w: 1370,
    lanes: [["Petugas", 160], ["Sistem KATO", 300], ["Supervisor", 130]],
    nodes: [
      ["s1", "msg", 85, 240, "Tugas siap (dari to-be 1)", { lw: 11 }], ["a1", "service", 220, 240, "Mengirim tugas via Telegram"], ["x", "error", 265, 272, "Gagal terkirim", { on: "a1", lp: [24, 26, "start"], lw: 8 }],
      ["p1", "user", 220, 90, "Menerima pesan tugas"], ["g1", "gw", 400, 90, "Respons dalam 10 menit?"],
      ["a4", "service", 400, 385, "Mengirim eskalasi ke supervisor"], ["s2", "msg", 540, 385, "Eskalasi (dari to-be 1)", { lw: 14 }], ["v1", "user", 400, 525, "Memilih petugas yang sama atau pengganti"],
      ["a3", "service", 570, 240, "Mencatat waktu mulai, mengirim tautan bukti"], ["p2", "task", 720, 90, "Membersihkan toilet"], ["p3", "user", 880, 90, "Mengambil foto bukti dengan kamera"], ["g2", "gw", 1030, 90, "Foto sudah baik?", { lp: [34, -14, "start"] }],
      ["a5", "service", 1030, 240, "Memeriksa foto bukti"], ["g3", "gw", 1160, 240, "Foto baru?"], ["a6", "service", 1290, 240, "Menyimpan bukti, status Selesai"], ["e", "end", 1290, 385, "Tiket selesai"],
    ],
    edges: [["s1", "a1"], ["a1", "p1", { s: "t", e: "b" }], ["p1", "g1"], ["x", "a4", { s: "b", e: "l" }], ["g1", "a3", { s: "r", e: "t", label: "Saya Kerjakan" }], ["g1", "a4", { s: "b", e: "t", label: "Tidak Bisa, atau tidak ada respons" }], ["s2", "a4", { s: "l", e: "r" }],
      ["a4", "v1", { s: "b", e: "t" }], ["v1", "a1", { s: "l", e: "b", label: "Tugaskan ulang", at: [226, 518, "start"] }], ["a3", "p2", { s: "r", e: "b" }], ["p2", "p3"], ["p3", "g2"], ["g2", "p3", { s: "t", e: "t", via: 28, label: "Foto ulang", at: [955, 22, "middle"] }],
      ["g2", "a5", { s: "b", e: "t", label: "Kirim foto" }], ["a5", "g3"], ["g3", "p3", { s: "b", e: "b", via: 340, label: "Tidak, foto lama", at: [1000, 333, "middle"] }], ["g3", "a6", { label: "Ya" }], ["a6", "e", { s: "b", e: "t" }]],
  }),
  model({
    id: "to-be-3-supervisor", name: "To-be 3: rekap dan pengelolaan oleh supervisor", w: 960,
    lanes: [["Sistem KATO", 140], ["Supervisor", 370]],
    nodes: [
      ["t", "timer", 85, 65, "Tanggal 1, 07.00 WIB", { lw: 12 }], ["a1", "service", 230, 65, "Menyusun rekap bulan lalu dan file Excel"], ["a2", "service", 410, 65, "Mengirim email ke setiap supervisor"],
      ["v1", "user", 410, 195, "Menerima email rekap"], ["e1", "end", 560, 195, "Selesai"],
      ["s", "start", 85, 380, "Perlu memantau", { lw: 10 }], ["v2", "user", 230, 380, "Masuk ke dashboard"], ["g", "gw", 400, 380, "Pilih aktivitas", { lp: [-8, -34, "end"] }],
      ["v3", "user", 620, 295, "Memantau tiket dan menugaskan ulang"], ["v4", "user", 620, 380, "Membuat rekap dan mengunduh Excel"], ["v5", "user", 620, 465, "Mengelola petugas, toilet, QR, aturan"], ["e2", "end", 830, 380, "Selesai", { lp: [26, 4, "start"] }],
    ],
    edges: [["t", "a1"], ["a1", "a2"], ["a2", "v1", { s: "b", e: "t" }], ["v1", "e1"], ["s", "v2"], ["v2", "g"], ["g", "v3", { s: "t", e: "l", label: "Tiket", at: [410, 288, "start"] }], ["g", "v4", { label: "Rekap" }], ["g", "v5", { s: "b", e: "l", label: "Data", at: [410, 458, "start"] }],
      ["v3", "e2", { s: "r", e: "t" }], ["v4", "e2"], ["v5", "e2", { s: "r", e: "b" }]],
  }),
];

export const bpmn = Object.fromEntries(models.map((m) => [m.id, { svg: bpmnSvg(m), xml: bpmnXml(m), name: m.name }]));

// DFD, Gane & Sarson notation: every flow is a horizontal arrow, so labels never cross. ----

/** Panels of one process: [kind, name, flows in, flows out] on the left and on the right. */
export function dfd(id, title, panels) {
  const W = 1120;
  const PX = [430, 690];
  let y = 10;
  let out = "";
  const rowsHeight = (items) => items.reduce((h, [, , i, o]) => h + (i.length + o.length) * 34 + 22, 0);
  for (const { no, name, left, right } of panels) {
    const h = Math.max(rowsHeight(left), rowsHeight(right), 96);
    out += `<rect x="${PX[0]}" y="${y}" width="${PX[1] - PX[0]}" height="${h}" rx="14" fill="#e6f3fe" stroke="#005bab" stroke-width="1.5"/><path d="M${PX[0]} ${y + 30}H${PX[1]}" stroke="#005bab"/>`;
    out += label(560, y + 20, [no], { weight: 700, size: 13 });
    const lines = wrap(name, 26);
    out += label(560, y + 30 + (h - 30) / 2 + 4 - ((lines.length - 1) * 17) / 2, lines, { weight: 600, size: 14 });
    for (const [items, side] of [[left, 0], [right, 1]]) {
      let ry = y + (h - rowsHeight(items)) / 2;
      for (const [kind, text, into, from] of items) {
        const bh = (into.length + from.length) * 34 + 6;
        const bx = side ? W - 160 : 10;
        if (kind === "store") out += `<path d="M${bx + 150} ${ry + 8}H${bx}V${ry + 8 + bh}H${bx + 150}" fill="#f6f5f4" stroke="#333" stroke-width="1.3"/>`;
        else out += `<rect x="${bx}" y="${ry + 8}" width="150" height="${bh}" rx="${kind === "process" ? 12 : 0}" fill="${kind === "process" ? "#e6f3fe" : "#fff8e5"}" stroke="${kind === "process" ? "#005bab" : "#8a5a00"}" stroke-width="1.3"/>`;
        const name2 = wrap(text, 19);
        out += label(bx + 75, ry + 8 + bh / 2 + 5 - ((name2.length - 1) * 16) / 2, name2, { weight: 600, size: 13 });
        [...into.map((t) => [t, true]), ...from.map((t) => [t, false])].forEach(([t, inward], k) => {
          const fy = ry + 8 + 3 + 24 + k * 34;
          const [near, far] = side ? [PX[1], bx] : [PX[0], bx + 150];
          const [x1, x2] = inward ? [far, near] : [near, far];
          out += `<path d="M${x1} ${fy}H${x2}" stroke="#333" stroke-width="1.2" marker-end="url(#d-${id})"/>` + label((near + far) / 2, fy - 6, [t], { size: 12 });
        });
        ry += bh + 16;
      }
    }
    y += h + 34;
  }
  return svg(W, y - 24, title, out, `d-${id}`);
}

// Use case ------------------------------------------------------------------------------------

export function useCases() {
  const uc = {
    1: [330, 60, "UC-01 Mengirim laporan"], 18: [330, 150, "UC-18 Memantau status laporan"], 6: [330, 285, "UC-06 Menerima atau menolak tugas"], 10: [330, 400, "UC-10 Mengirim foto bukti"], 11: [330, 500, "UC-11 Mengambil ulang foto"], 19: [330, 615, "UC-19 Menghubungkan Telegram"],
    3: [610, 60, "UC-03 Membuat tiket"], 2: [610, 150, "UC-02 Memvalidasi laporan dengan AI"], 5: [610, 240, "UC-05 Mengirim tugas ke petugas"], 7: [610, 330, "UC-07 Mengirim eskalasi"], 12: [610, 430, "UC-12 Menyimpan bukti dan waktu"], 13: [610, 530, "UC-13 Mengirim rekap bulanan"],
    4: [890, 60, "UC-04 Membuat saran tugas"], 8: [890, 240, "UC-08 Menugaskan ulang"], 16: [890, 330, "UC-16 Melihat dashboard dan rekap"], 17: [890, 420, "UC-17 Mengelola petugas"], 20: [890, 510, "UC-20 Mengelola area, toilet, dan QR"], 21: [890, 600, "UC-21 Mengatur aturan operasional"], 15: [610, 640, "UC-15 Mendaftar dan masuk"],
  };
  const RX = 108;
  const RY = 29;
  const edge = (a, b) => {
    const [x1, y1] = uc[a];
    const [x2, y2] = uc[b];
    const k = (x, y) => 1 / Math.hypot(x / RX, y / RY);
    const t = k(x2 - x1, y2 - y1);
    return [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, x2 - (x2 - x1) * t, y2 - (y2 - y1) * t];
  };
  let out = `<rect x="205" y="10" width="810" height="690" rx="10" fill="#fafafa" stroke="#777"/>` + label(1003, 690, ["Sistem KATO"], { anchor: "end", weight: 700, size: 14 });
  const actor = (x, y, name) =>
    `<g fill="none" stroke="#111" stroke-width="1.8"><circle cx="${x}" cy="${y - 34}" r="11" fill="#fff"/><path d="M${x} ${y - 23}V${y + 8}M${x - 18} ${y - 12}H${x + 18}M${x - 14} ${y + 30}L${x} ${y + 8}L${x + 14} ${y + 30}"/></g>` + label(x, y + 48, wrap(name, 16), { weight: 600, size: 13 });
  const link = (ax, ay, id, right) => `<path d="M${ax} ${ay}L${uc[id][0] + (right ? RX : -RX)} ${uc[id][1]}" stroke="#555" stroke-width="1.2"/>`;
  out += [1, 18].map((u) => link(112, 100, u)).join("") + [6, 10, 19].map((u) => link(112, 400, u)).join("");
  out += [8, 16, 17, 20, 21].map((u) => link(1108, 420, u, true)).join("") + link(1108, 60, 4, true) + link(1108, 60, 2, true);
  for (const [a, b, kind, dy = -5] of [[1, 3, "include"], [3, 2, "include"], [2, 4, "include"], [5, 2, "extend"], [7, 6, "extend", 4], [8, 5, "include"], [10, 12, "include"], [11, 10, "extend"], [21, 15, "include", 14]]) {
    const [x1, y1, x2, y2] = edge(a, b);
    out += `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="#333" stroke-dasharray="5 4" marker-end="url(#ucao)"/>`;
    out += label((x1 + x2) / 2 + (x1 === x2 ? 8 : 0), (y1 + y2) / 2 + (x1 === x2 ? 4 : dy), [`«${kind}»`], { anchor: x1 === x2 ? "start" : "middle", size: 11, halo: true });
  }
  for (const [x, y, text] of Object.values(uc)) {
    const lines = wrap(text, 24);
    out += `<ellipse cx="${x}" cy="${y}" rx="${RX}" ry="${RY}" fill="#fff" stroke="#005bab" stroke-width="1.4"/>` + label(x, y + 4 - ((lines.length - 1) * 15) / 2, lines);
  }
  out += actor(85, 110, "Pelapor") + actor(85, 410, "Petugas") + actor(1140, 430, "Supervisor") + actor(1140, 70, "Layanan AI (Gemini)");
  out += `<path d="M1030 560h165l15 15v105h-180z" fill="#fff8e5" stroke="#8a5a00"/>` + label(1040, 580, ["UC-16, UC-17, dan UC-20", "juga «include» UC-15.", "Supervisor juga memakai", "UC-15 dan UC-19, serta", "menerima hasil UC-13."], { anchor: "start" });
  return svg(1220, 710, "Use case diagram KATO", out, "uca");
}
