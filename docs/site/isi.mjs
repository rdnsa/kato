// Content of the KATO documentation. Figures come from diagram.mjs; `mermaid` blocks are rendered by build.mjs.
import { bpmn, dfd, useCases } from "./diagram.mjs";
import { allCases, testCases } from "./testcase.mjs";

const esc = (s) => String(s).replace(/&(?!\w+;)/g, "&amp;");
const STATUS = { Terpenuhi: "ok", Lulus: "ok", Sebagian: "warn", Berubah: "warn", "Belum diuji": "warn", "Belum ada": "bad", Gagal: "bad" };
const cell = (c) => (/^[A-Z]{2,3}-\d+$/.test(c) ? `<span class="id">${c}</span>` : STATUS[c] ? `<span class="st ${STATUS[c]}">${c}</span>` : esc(c));
const table = (head, rows) =>
  `<div class="scroll"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${cell(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
const ul = (...items) => `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`;
const ol = (...items) => `<ol>${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ol>`;
const p = (...t) => t.map((x) => `<p>${esc(x)}</p>`).join("");
let figNo = 0;
const fig = (svg, caption, wide = false) => `<figure class="${wide ? "wide" : ""}"><div class="scroll sheet">${svg}</div><figcaption>Gambar ${++figNo}. ${caption}</figcaption></figure>`;
const mm = (code, caption, wide) => fig(`<pre class="mermaid">${code.replace(/</g, "&lt;")}</pre>`, caption, wide);
const shot = (name, caption) => `<figure class="shot"><img src="img/${name}.webp" alt="${caption}" width="393" height="780" loading="eager"><figcaption>${caption}</figcaption></figure>`;

const deployment = () => {
  const t = (x, y, s, o = "") => `<text x="${x}" y="${y}" text-anchor="middle" font-size="13" fill="#111" ${o}>${s}</text>`;
  const node = (x, y, w, h, title) => `<path d="M${x} ${y}l12 -12h${w}v${h}l-12 12z" fill="#e9e7e4" stroke="#555"/><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#f6f5f4" stroke="#555"/><path d="M${x + w} ${y}l12 -12" stroke="#555"/>${t(x + w / 2, y + 22, title, 'font-weight="600"')}`;
  const box = (x, y, w, h, ...l) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="#e6f3fe" stroke="#0075de"/>${l.map((s, i) => t(x + w / 2, y + h / 2 + 5 + (i - (l.length - 1) / 2) * 18, s)).join("")}`;
  const line = (d, x, y, s, both) => `<path d="${d}" fill="none" stroke="#333" stroke-width="1.3" marker-end="url(#dep)" ${both ? 'marker-start="url(#dep)"' : ""}/>${t(x, y, s)}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1120 440" width="1120" role="img" font-family="Inter, sans-serif"><defs><marker id="dep" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#333"/></marker></defs>
${node(20, 130, 190, 150, "Perangkat pengguna")}${box(40, 175, 150, 70, "Browser", "(web KATO)")}
${node(330, 40, 270, 360, "Cloudflare")}${box(355, 175, 220, 70, "Worker kato", "web, API Express, webhook, cron")}${box(355, 320, 100, 56, "D1", "database")}${box(475, 320, 100, 56, "R2", "foto")}
${node(760, 40, 160, 60, "Google")}${t(840, 84, "Gemini API")}${node(760, 180, 160, 60, "Telegram")}${t(840, 224, "Bot API")}${node(760, 320, 160, 60, "Resend")}${t(840, 364, "Email API")}
${node(985, 160, 115, 100, "Ponsel")}${box(995, 193, 95, 54, "Aplikasi", "Telegram")}
${line("M190 210H353", 271, 202, "HTTPS", true)}
${line("M405 245V318", 372, 286, "SQL", true)}${line("M525 245V318", 550, 286, "file", true)}
${line("M575 190H660V70H758", 712, 60, "validasi")}${line("M575 210H758", 680, 202, "pesan, webhook", true)}${line("M575 230H660V350H758", 708, 340, "rekap")}
${line("M932 210H993", 962, 202, "", true)}</svg>`;
};

const prd = () => `
<h3>1.1 Ringkasan produk</h3>
${p("KATO adalah sistem pelaporan kebersihan toilet berbasis web untuk UPI Kampus Tasikmalaya. Pengguna toilet memindai QR di pintu, menulis keluhan, dan mengambil satu foto. AI memeriksa laporan itu, lalu petugas di area tersebut menerima tugas lewat Telegram dan menutupnya dengan foto bukti. Supervisor menangani tugas yang tidak diambil dan memantau semuanya dari dashboard.")}
<h3>1.2 Masalah yang diselesaikan</h3>
${p("Toilet dibersihkan tiga kali sehari (07.00–08.00, 12.00, dan 15.30 WIB), tetapi dapat kotor lagi di antara jadwal itu. Observasi 8 September 2026 pukul 09.00 menemukan toilet Gedung Dewi Sartika Lantai 4 kotor, becek, berbau, dan kehabisan sabun, tidak lama setelah jadwal pagi selesai.")}
${ul("Pengguna toilet tidak tahu harus melapor ke siapa, sehingga masalah dibiarkan.", "Aduan tidak punya lokasi, bukti, dan catatan yang jelas.", "Tidak ada kepastian siapa yang menangani dan kapan selesai.", "Checklist kertas menunjukkan pekerjaan dicatat, bukan kondisi toilet setelahnya.")}
<h3>1.3 Tujuan dan ukuran keberhasilan</h3>
${table(["Tujuan", "Ukuran", "Sumber data", "Target"], [
  ["Laporan cepat direspons", "Waktu dari tiket dibuat sampai petugas menekan Saya Kerjakan", "Rekap: rata-rata respons", "Petugas menjawab dalam 10 menit sejak pesan terkirim (BR-17)"],
  ["Masalah benar-benar selesai", "Persentase laporan berstatus Selesai", "Rekap: selesai dan masuk", "Ditetapkan bersama supervisor setelah data sebulan"],
  ["Penanganan cepat tuntas", "Waktu dari tiket dibuat sampai foto bukti diterima", "Rekap: rata-rata selesai", "Ditetapkan bersama supervisor setelah data sebulan"],
  ["Toilet bermasalah dikenali", "Jumlah laporan per toilet dalam satu periode", "Rekap: per toilet", "Ditandai mulai 5 laporan, dapat diatur"],
])}
<h3>1.4 Pengguna</h3>
${table(["Peran", "Kebutuhan", "Cara memakai KATO"], [
  ["Pelapor: mahasiswa, dosen, tenaga kependidikan, pengunjung", "Melapor cepat, tanpa akun dan tanpa memasang aplikasi", "Web di ponsel lewat QR atau pilihan lokasi"],
  ["Petugas kebersihan", "Tahu lokasi dan pekerjaan dengan jelas, tanpa login", "Pesan Telegram dan satu tautan tugas"],
  ["Supervisor kebersihan", "Menangani eskalasi, memantau, merekap, dan mengelola data", "Dashboard dengan login, Telegram, dan email"],
])}
<h3>1.5 Ruang lingkup</h3>
<div class="two"><div><h4>Termasuk</h4>${ul("Pelaporan lewat QR atau pilihan lokasi manual", "Validasi dan saran tugas oleh AI", "Penugasan, konfirmasi, dan eskalasi lewat Telegram", "Foto bukti dari kamera", "Dashboard, rekap harian, mingguan, bulanan, dan Excel", "Rekap bulanan lewat email", "Pengelolaan petugas, area, toilet, QR, dan aturan")}</div>
<div><h4>Tidak termasuk</h4>${ul("Jadwal kerja, shift, dan presensi petugas", "Checklist pembersihan rutin", "Pengadaan perlengkapan dan perbaikan fisik", "Integrasi dengan aplikasi kampus lain", "Pemeringkatan prioritas laporan oleh AI", "Perubahan status tiket secara manual oleh supervisor")}</div></div>
<h3>1.6 Kebutuhan fungsional</h3>
${p("Nomor FR mengikuti proposal Kelompok 5. Kolom status menunjukkan kondisi sistem per 14 Desember 2026.")}
${table(["ID", "Kebutuhan", "Prioritas", "Status", "Catatan"], [
  ["FR-01", "Memindai QR membuka formulir dengan lokasi terisi, tanpa login", "Must", "Terpenuhi", "Lokasi juga dapat dipilih manual"],
  ["FR-02", "Formulir mewajibkan foto dan deskripsi minimal 15 karakter", "Must", "Terpenuhi", "Batas karakter dapat diatur"],
  ["FR-03", "Membuat tiket bernomor unik setelah formulir dikirim", "Must", "Terpenuhi", "Format KTO-000001"],
  ["FR-04", "AI memeriksa duplikasi dan kesesuaian isi", "Should", "Terpenuhi", "Google Gemini. Foto ditolak hanya jika hitam, tidak dapat dikenali, atau jelas bukan toilet"],
  ["FR-05", "AI membuat saran tugas", "Should", "Terpenuhi", "Dua kalimat, maksimal 220 karakter: yang terlihat di foto, lalu yang perlu dikerjakan. Tampil di pesan tugas dan kartu tiket dashboard"],
  ["FR-06", "Mengirim tugas ke petugas area dengan tombol Saya Kerjakan", "Must", "Berubah", "Telegram menggantikan WhatsApp"],
  ["FR-07", "Batas respons 10 menit, lalu diteruskan ke supervisor", "Must", "Terpenuhi", "Petugas juga dapat menekan Tidak Bisa"],
  ["FR-08", "Supervisor meneruskan tugas ke petugas yang sama atau pengganti", "Must", "Terpenuhi", "Dari tombol Telegram atau dashboard"],
  ["FR-09", "Membalas konfirmasi dengan instruksi dan tautan bukti", "Must", "Terpenuhi", "Status menjadi Dikerjakan"],
  ["FR-10", "Pilihan mengulang atau mengirim foto bukti", "Must", "Terpenuhi", "Tombol Foto ulang dan Kirim foto"],
  ["FR-11", "Mencatat lokasi, masalah, dan waktu selesai", "Must", "Terpenuhi", "Tersimpan pada tiket dan riwayat"],
  ["FR-12", "Mengirim rekap bulanan lewat email", "Should", "Sebagian", "Sebelum ada domain sendiri, email hanya sampai ke pemilik akun Resend"],
  ["FR-13", "Login supervisor dan dashboard tiket", "Should", "Terpenuhi", "Sesi berakhir setelah 30 menit tidak aktif"],
  ["FR-14", "Rekap harian dan mingguan", "Should", "Terpenuhi", "Ditambah rekap bulanan dan Excel"],
  ["FR-15", "Mengelola petugas dan wilayah kerjanya", "Should", "Terpenuhi", "Petugas dinonaktifkan, tidak dihapus"],
])}
<h3>1.7 Kebutuhan nonfungsional</h3>
${table(["Aspek", "Kebutuhan", "Cara dipenuhi", "Status"], [
  ["Kemudahan", "Pelaporan maksimal tiga langkah tanpa login", "Pindai, isi dan foto, kirim", "Terpenuhi"],
  ["Kinerja", "Respons cepat, dashboard mendekati real-time", "Data dashboard diperbarui tiap 20 detik. Kecepatan belum diukur dengan uji beban", "Belum diuji"],
  ["Keamanan", "Login supervisor, tautan tugas unik, foto dari kamera", "Sesi aman, tautan bertanda tangan digital, kamera langsung", "Sebagian"],
  ["Keandalan", "Laporan tidak hilang saat koneksi putus", "Laporan disimpan di ponsel dan dikirim ulang. Foto bukti belum diantrekan", "Sebagian"],
  ["Ketersediaan", "Dapat diakses 24 jam", "Berjalan di Cloudflare tanpa server sendiri. Belum ada pemantauan uptime", "Belum diuji"],
  ["Skalabilitas", "Toilet, area, dan petugas dapat bertambah", "Ditambahkan dari dashboard tanpa mengubah kode", "Terpenuhi"],
  ["Pemeliharaan", "Batas waktu dan isi pesan dapat diubah", "Halaman Manajemen, bagian Pengaturan", "Terpenuhi"],
  ["Kompatibilitas", "Chrome dan Safari di ponsel", "Web responsif dengan kamera bawaan sebagai cadangan. Belum diuji sistematis di banyak perangkat", "Belum diuji"],
])}
<h3>1.8 Aturan bisnis</h3>
${table(["ID", "Aturan", "Status", "Penerapan"], [
  ["BR-01", "Satu QR untuk satu toilet", "Terpenuhi", "Token acak unik per toilet"],
  ["BR-02", "QR tidak dikenal atau nonaktif ditolak", "Terpenuhi", "Pesan kesalahan tampil dan dicatat di log"],
  ["BR-03", "Lokasi terkunci setelah ditetapkan", "Terpenuhi", "Berasal dari QR atau daftar resmi"],
  ["BR-04", "Pelapor tidak perlu akun dan tidak melihat data internal", "Terpenuhi", "Halaman status umum hanya memuat lokasi, status, alasan penolakan, dan waktu. Foto, deskripsi, dan saran tugas hanya tampil di perangkat yang mengirim laporan"],
  ["BR-05", "Supervisor wajib login, sesi 30 menit", "Terpenuhi", "Dihitung dari aktivitas terakhir"],
  ["BR-06", "Akses sesuai peran, percobaan di luar wewenang dicatat", "Sebagian", "Akses ditolak dengan kode 401, belum ada log khusus"],
  ["BR-07", "Tautan tugas hanya untuk satu tiket", "Berubah", "Tautan mati saat tugas dialihkan. Setelah selesai hanya menampilkan halaman selesai"],
  ["BR-08", "Laporan wajib punya lokasi, foto, dan 15 karakter", "Terpenuhi", "Diperiksa di ponsel dan di server"],
  ["BR-09", "Foto laporan harus layak dan dari kamera", "Sebagian", "JPEG, sisi terpendek minimal 320 piksel, maksimal 15 MB. Lihat catatan kamera di 1.10"],
  ["BR-10", "Nomor tiket unik dan waktu dari server", "Terpenuhi", "Penghitung di database"],
  ["BR-11", "Semua laporan divalidasi AI sebelum ke petugas", "Terpenuhi", "Jika AI gagal 3 kali, laporan diterima tanpa saran AI dan tetap dikirim ke petugas"],
  ["BR-12", "Laporan duplikat ditautkan ke tiket induk", "Terpenuhi", "Tidak mengirim pesan baru"],
  ["BR-13", "Laporan tidak sesuai ditolak dengan alasan", "Terpenuhi", "Tetap tersimpan"],
  ["BR-14", "Saran AI bukan kewajiban dan tidak mengubah status", "Terpenuhi", "Ditampilkan sebagai saran"],
  ["BR-15", "Petugas dipilih dari area yang sama dan aktif", "Terpenuhi", "Harus terhubung ke Telegram. Dipilih yang tugasnya paling sedikit. Kalau area tidak punya petugas yang terhubung, dipilih dari area lain"],
  ["BR-16", "Pesan tugas memuat lokasi, tugas, tautan, tombol", "Berubah", "Lewat Telegram, tanpa data pelapor"],
  ["BR-17", "Batas respons 10 menit", "Terpenuhi", "Dapat diatur 1–120 menit"],
  ["BR-18", "Supervisor meneruskan ke petugas terdaftar", "Terpenuhi", "Setiap penerusan dicatat"],
  ["BR-19", "Bukti hanya setelah Saya Kerjakan", "Terpenuhi", "Waktu mulai dicatat"],
  ["BR-20", "Foto bukti langsung dari kamera", "Sebagian", "Lihat catatan kamera di 1.10"],
  ["BR-21", "Foto yang sama tidak boleh dipakai lagi", "Terpenuhi", "Sidik jari file dibandingkan dan penolakan dicatat"],
  ["BR-22", "Ada pilihan mengulang foto", "Terpenuhi", "Hanya foto yang dikirim yang disimpan"],
  ["BR-23", "Hanya petugas penanggung jawab yang menutup tiket", "Terpenuhi", "Lewat tautan tugasnya"],
  ["BR-24", "Semua waktu memakai waktu server", "Terpenuhi", "Dasar waktu respons dan waktu selesai"],
  ["BR-25", "Riwayat tidak dapat diubah atau dihapus", "Terpenuhi", "Dikunci oleh trigger database"],
  ["BR-26", "Dashboard hanya untuk supervisor", "Terpenuhi", "Perlu sesi login"],
  ["BR-27", "Rekap harian dan mingguan, ekspor Excel", "Terpenuhi", "Ditambah bulanan"],
  ["BR-28", "Rekap bulanan otomatis lewat email", "Sebagian", "Dicoba sampai 12 kali. Dibatasi Resend seperti FR-12"],
  ["BR-29", "Petugas dinonaktifkan, bukan dihapus", "Terpenuhi", "Nomor HP hanya terlihat oleh supervisor"],
  ["BR-30", "Aturan dapat diubah dan tidak berlaku surut", "Terpenuhi", "Setiap perubahan disimpan sebagai revisi"],
  ["BR-31", "Data pelapor seminimal mungkin", "Terpenuhi", "ID perangkat disimpan sebagai kode hash"],
  ["BR-32", "Laporan dan bukti dikirim ulang saat koneksi pulih", "Sebagian", "Berlaku untuk laporan. Foto bukti dikirim ulang oleh petugas"],
])}
<h3>1.9 Perubahan dari proposal</h3>
${table(["Bagian", "Proposal", "Sistem sekarang", "Alasan"], [
  ["Kanal pesan", "WhatsApp", "Telegram", "Gateway WhatsApp yang direncanakan perlu server yang selalu menyala. Telegram berjalan langsung dari Cloudflare"],
  ["Persiapan petugas", "Cukup nomor WhatsApp", "Petugas menekan Start sekali", "Bot Telegram tidak boleh memulai percakapan"],
  ["Pembuatan tiket", "Bab 4: setelah laporan valid", "Sebelum validasi", "Pelapor langsung mendapat nomor (FR-03) dan laporan yang ditolak tetap tercatat (BR-13)"],
  ["Menolak tugas", "Menunggu 10 menit", "Tombol Tidak Bisa", "Supervisor tahu lebih cepat"],
  ["Status laporan", "Belum menjadi use case", "Halaman status publik", "Pelapor dapat memantau dengan nomor tiket"],
])}
<h3>1.10 Batasan dan pekerjaan berikutnya</h3>
${ul("Kamera: jika browser tidak dapat membuka kamera, KATO memakai kamera bawaan ponsel. Sebagian perangkat dapat menawarkan galeri pada langkah itu, dan server tidak dapat membuktikan asal foto.", "Email: domain sendiri perlu diverifikasi di Resend agar semua supervisor menerima rekap.", "Telegram: per 10 Desember 2026 baru 2 dari 10 petugas terhubung dan belum ada supervisor yang terhubung. Tugas yang ditolak sementara hanya terlihat di dashboard.", "Foto gelap: AI menolak foto yang terlalu gelap, termasuk saat keluhannya tentang lampu. Aturan ini perlu diputuskan bersama supervisor.", "Uji penerimaan pengguna belum dilakukan. Lembarnya ada di bab 7.")}`;

const proses = () => `
<h3>2.1 Proses saat ini (as-is)</h3>
${p("Ada tiga alur yang berjalan sendiri-sendiri: pengguna menemukan masalah tetapi tidak melapor, petugas membersihkan sesuai jadwal dan mengisi checklist, dan manajemen mengecek secara acak. Tidak ada alur yang menghubungkan temuan pengguna dengan petugas.")}
${fig(bpmn["as-is"].svg, "BPMN as-is. Disusun dari model dan uraian proses di proposal bab 4.1 dan 4.2.", true)}
<h3>2.2 Proses dengan KATO (to-be)</h3>
${p("Diagram pertama memuat seluruh proses to-be, dari laporan sampai rekap bulanan. Kotak biru dikerjakan otomatis oleh sistem.")}
${fig(bpmn["to-be-lengkap"].svg, "BPMN to-be keseluruhan. Rekap bulanan dan pekerjaan di dashboard punya titik mulai sendiri karena tidak bergantung pada satu laporan.", true)}
<h3>2.3 Proses to-be per bagian</h3>
${p("Tiga diagram berikut memuat proses yang sama dalam bagian yang lebih kecil. Amplop menandai sambungan dari to-be 1 ke to-be 2.")}
${fig(bpmn["to-be-1-pelaporan"].svg, "BPMN to-be 1: dari pelapor sampai tugas siap dikirim.", true)}
${fig(bpmn["to-be-2-penanganan"].svg, "BPMN to-be 2: penugasan, eskalasi, dan penyelesaian. Penugasan ulang memulai batas 10 menit yang baru.", true)}
${fig(bpmn["to-be-3-supervisor"].svg, "BPMN to-be 3: rekap otomatis dan pekerjaan supervisor di dashboard.", true)}
<h3>2.4 Perbedaan as-is dan to-be</h3>
${table(["Aspek", "As-is", "To-be"], [
  ["Pelaporan", "Pengguna tidak tahu harus melapor ke siapa", "Formulir lewat QR dengan foto dan keluhan"],
  ["Validasi", "Tidak ada laporan yang diperiksa", "AI memeriksa kesesuaian dan duplikasi"],
  ["Pemicu penanganan", "Jadwal rutin atau pengecekan acak", "Laporan valid langsung menjadi tugas"],
  ["Instruksi kerja", "Arahan lisan", "Lokasi, masalah, dan saran tugas tertulis"],
  ["Konfirmasi", "Tidak ada", "Tombol Saya Kerjakan atau Tidak Bisa"],
  ["Batas respons", "Tidak ada", "10 menit, lalu eskalasi"],
  ["Bukti", "Checklist kertas", "Foto setelah dibersihkan"],
  ["Catatan", "Teguran lisan tidak tercatat", "Riwayat setiap perubahan yang tidak dapat dihapus"],
  ["Evaluasi", "Rekap checklist bulanan", "Dashboard, rekap per periode, Excel, dan email bulanan"],
])}`;

const E = (n, i, o) => ["entity", n, i, o];
const D = (n, i, o) => ["store", n, i, o];
const P = (n, i, o) => ["process", n, i, o];
const alir = () => `
${p("DFD memakai notasi Gane dan Sarson: kotak kuning adalah entitas luar, kotak biru adalah proses, dan kotak terbuka adalah penyimpanan data. Nama D1, D2, dan D3 mengikuti proposal dan berbeda dari Cloudflare D1, yaitu nama produk databasenya. Entitas dan penyimpanan yang sama digambar ulang di tiap proses agar garis tidak bersilangan.")}
<h3>3.1 Diagram konteks (level 0)</h3>
${fig(dfd("konteks", "Diagram konteks KATO", [{ no: "0", name: "Sistem Pelaporan Kebersihan Toilet (KATO)",
  left: [E("Pelapor", ["Lokasi toilet, keluhan, foto kondisi"], ["Nomor tiket, status, alasan penolakan"]), E("Petugas", ["Persetujuan Start Telegram, jawaban tugas", "Foto bukti"], ["Tugas, saran, tautan, instruksi bukti"])],
  right: [E("Supervisor", ["Akun, login, data petugas dan toilet", "Pilihan periode, penugasan ulang"], ["Dashboard, rekap, file Excel", "Eskalasi Telegram, email bulanan"]), E("Layanan AI (Gemini)", ["Hasil validasi, kategori, saran tugas"], ["Foto, keluhan, laporan aktif"])] }]), "Diagram konteks. Telegram dan Resend adalah kanal pengiriman, sehingga tidak digambar sebagai entitas.", true)}
<h3>3.2 DFD level 1</h3>
${fig(dfd("l1a", "DFD level 1, proses 1 sampai 3", [
  { no: "1.0", name: "Terima dan Validasi Laporan", left: [E("Pelapor", ["Lokasi toilet, keluhan, foto kondisi"], ["Nomor tiket, status, alasan penolakan"]), E("Layanan AI (Gemini)", ["Hasil validasi, kategori, saran tugas"], ["Foto, keluhan, laporan aktif"])], right: [D("D1 Tiket Laporan", ["Laporan aktif di toilet yang sama"], ["Tiket, foto, hasil validasi"]), D("D2 Petugas dan Lokasi", ["Data toilet dari QR atau daftar"], []), P("2.0 Kelola Penugasan", [], ["Tiket valid dan saran tugas"])] },
  { no: "2.0", name: "Kelola Penugasan Petugas", left: [P("1.0 Terima Laporan", ["Tiket valid dan saran tugas"], []), E("Petugas", ["Saya Kerjakan atau Tidak Bisa"], ["Tugas, tautan, instruksi bukti"]), E("Supervisor", ["Petugas yang dipilih"], ["Eskalasi dan alasannya"])], right: [D("D1 Tiket Laporan", ["Status dan batas waktu"], ["Penugasan, status, riwayat"]), D("D2 Petugas dan Lokasi", ["Area, status aktif, ID chat"], []), D("D3 Akun Supervisor", ["ID chat supervisor"], [])] },
  { no: "3.0", name: "Selesaikan Tiket", left: [E("Petugas", ["Tautan tugas, foto bukti"], ["Detail tugas, hasil pemeriksaan foto"])], right: [D("D1 Tiket Laporan", ["Tiket, sidik jari foto lama"], ["Foto bukti, waktu selesai, status"])] },
]), "DFD level 1, proses 1.0 sampai 3.0.", true)}
${fig(dfd("l1b", "DFD level 1, proses 4 sampai 6", [
  { no: "4.0", name: "Tampilkan dan Kirim Rekap", left: [E("Supervisor", ["Filter tiket, periode rekap"], ["Dashboard, rekap, Excel, email"])], right: [D("D1 Tiket Laporan", ["Tiket, penugasan, riwayat"], []), D("D3 Akun Supervisor", ["Sesi login, alamat email"], []), D("D4 Pengaturan", ["Jadwal rekap, ambang toilet"], [])] },
  { no: "5.0", name: "Kelola Petugas, Lokasi, dan Pengaturan", left: [E("Supervisor", ["Data petugas, area, toilet, aturan"], ["Daftar data, QR, link Telegram"]), E("Petugas", ["Start dari link pribadi"], ["Konfirmasi terhubung"])], right: [D("D2 Petugas dan Lokasi", ["Data petugas, area, toilet"], ["Data baru, ID chat, token QR"]), D("D3 Akun Supervisor", ["Sesi login"], []), D("D4 Pengaturan", ["Aturan yang berlaku"], ["Revisi aturan"])] },
  { no: "6.0", name: "Kelola Akun Supervisor", left: [E("Supervisor", ["Data daftar, login, Start Telegram"], ["Sesi login, konfirmasi"])], right: [D("D3 Akun Supervisor", ["Hash kata sandi, sesi"], ["Akun, sesi baru, ID chat"])] },
]), "DFD level 1, proses 4.0 sampai 6.0.", true)}
<h3>3.3 DFD level 2: proses 2.0 Kelola Penugasan</h3>
${fig(dfd("l2", "DFD level 2 proses 2.0", [
  { no: "2.1", name: "Pilih Petugas", left: [P("1.0 Terima Laporan", ["Tiket valid dan saran tugas"], [])], right: [D("D2 Petugas dan Lokasi", ["Petugas aktif dan terhubung, di area dulu lalu area lain"], []), D("D1 Tiket Laporan", ["Jumlah tugas terbuka per petugas"], ["Penugasan baru"]), P("2.2 Kirim Tugas", [], ["Penugasan"]), P("2.4 Eskalasi", [], ["Tidak ada petugas terhubung sama sekali"])] },
  { no: "2.2", name: "Kirim Tugas", left: [P("2.1 dan 2.4", ["Penugasan"], []), E("Petugas", [], ["Lokasi, masalah, saran, tombol"])], right: [D("D1 Tiket Laporan", [], ["Waktu kirim dan batas waktu"]), P("2.4 Eskalasi", [], ["Pesan gagal terkirim"])] },
  { no: "2.3", name: "Proses Respons", left: [E("Petugas", ["Saya Kerjakan atau Tidak Bisa"], ["Tautan foto bukti"])], right: [D("D1 Tiket Laporan", ["Batas waktu penugasan"], ["Waktu terima atau penolakan"]), P("2.4 Eskalasi", [], ["Ditolak atau lewat batas waktu"])] },
  { no: "2.4", name: "Eskalasi dan Penugasan Ulang", left: [P("2.1, 2.2, 2.3", ["Alasan eskalasi"], []), E("Supervisor", ["Petugas yang dipilih"], ["Eskalasi dan pilihan petugas"])], right: [D("D3 Akun Supervisor", ["ID chat supervisor"], []), D("D1 Tiket Laporan", [], ["Eskalasi dan penugasan baru"]), P("2.2 Kirim Tugas", [], ["Penugasan"])] },
]), "DFD level 2 untuk proses penugasan.", true)}
<h3>3.4 Isi penyimpanan data</h3>
${table(["Penyimpanan", "Isi", "Tabel di database"], [
  ["D1 Tiket Laporan", "Tiket, penugasan, riwayat, foto, pesan bertombol", "tickets, assignments, ticket_events, photos, prompts"],
  ["D2 Petugas dan Lokasi", "Petugas, area kerja, area, toilet", "staff, staff_areas, areas, toilets"],
  ["D3 Akun Supervisor", "Akun dan sesi login", "supervisors, sessions"],
  ["D4 Pengaturan", "Riwayat aturan operasional", "settings_revisions"],
])}`;

const uml = () => `
<h3>4.1 Use case diagram</h3>
${fig(useCases(), "Use case diagram. Nomor UC-01 sampai UC-17 mengikuti proposal. UC-18 sampai UC-21 ditambahkan sesuai sistem yang dibangun.", true)}
${p("UC-09 (membuka halaman foto bukti) sudah termasuk dalam UC-10, dan UC-14 (menerima rekap) adalah hasil UC-13, sehingga keduanya tidak digambar terpisah.")}
<h4>Skenario UC-01: Mengirim laporan</h4>
${table(["Bagian", "Isi"], [
  ["Aktor", "Pelapor"], ["Kondisi awal", "QR toilet aktif, atau toilet ada di daftar lokasi"],
  ["Alur utama", "1. Pelapor memindai QR. 2. Sistem menampilkan formulir dengan lokasi terisi. 3. Pelapor menulis keluhan dan mengambil foto. 4. Pelapor menekan Kirim laporan. 5. Sistem memberi nomor tiket. 6. AI memvalidasi, lalu tugas dikirim ke petugas."],
  ["Alur lain", "Lokasi dipilih manual. Tanpa koneksi, laporan disimpan di ponsel dan dikirim saat koneksi pulih. Foto yang terlalu gelap tidak dapat dikirim dari kamera. Laporan tidak sesuai ditolak dengan alasan. Laporan yang sama ditautkan ke tiket induk. Jika AI gagal 3 kali, laporan diterima tanpa saran AI."],
  ["Kondisi akhir", "Tiket tersimpan dengan status yang dapat dipantau pelapor"],
])}
<h4>Skenario UC-06: Menerima atau menolak tugas</h4>
${table(["Bagian", "Isi"], [
  ["Aktor", "Petugas"], ["Kondisi awal", "Petugas aktif, bertugas di area toilet, dan terhubung ke Telegram"],
  ["Alur utama", "1. Petugas menerima pesan tugas. 2. Petugas menekan Saya Kerjakan dalam 10 menit. 3. Sistem mencatat waktu dan mengirim tautan foto bukti."],
  ["Alur lain", "Petugas menekan Tidak Bisa, atau tidak menjawab dalam 10 menit. Tiket dieskalasi ke supervisor."],
  ["Kondisi akhir", "Tiket berstatus Dikerjakan atau Dieskalasi"],
])}
<h3>4.2 Activity diagram</h3>
${mm(`flowchart TD
  A((Mulai)) --> B{Cara menentukan lokasi}
  B -->|QR| C[Pindai QR di pintu toilet]
  B -->|Manual| D[Pilih gedung, lantai, dan toilet]
  C --> E[Tulis keluhan]
  D --> E
  E --> F[Ambil foto]
  F --> G{Foto dan keluhan lengkap?}
  G -->|Belum| E
  G -->|Ya| H[Kirim laporan]
  H --> I{Ada koneksi?}
  I -->|Tidak| J[Simpan di ponsel, kirim saat koneksi pulih]
  J --> H
  I -->|Ya| K[Terima nomor tiket]
  K --> L[Pantau halaman status]
  L --> M((Selesai))`, "Activity diagram pelapor.")}
<h3>4.3 Sequence diagram</h3>
${mm(`sequenceDiagram
  actor P as Pelapor
  participant W as KATO Worker
  participant DB as Database dan foto
  participant AI as Gemini
  participant T as Telegram
  actor S as Petugas
  P->>W: Kirim lokasi, keluhan, foto
  W->>DB: Simpan foto, tiket, dan pekerjaan validasi
  W-->>P: Nomor tiket
  W->>AI: Foto, keluhan, laporan aktif
  AI-->>W: Valid, kategori, saran tugas
  W->>DB: Pilih petugas, simpan penugasan
  W->>T: Pesan tugas dan dua tombol
  T->>S: Tugas kebersihan baru
  S->>T: Saya Kerjakan
  T->>W: Webhook berisi tombol yang ditekan
  W->>DB: Status Dikerjakan, waktu mulai
  W->>T: Tautan foto bukti
  T->>S: Instruksi dan tautan
  S->>W: Kirim foto bukti
  W->>DB: Cek foto lama, simpan bukti, status Selesai
  W-->>S: Laporan terselesaikan`, "Sequence diagram alur normal, dari laporan sampai selesai.")}
${mm(`sequenceDiagram
  participant C as Cron tiap menit
  participant W as KATO Worker
  participant DB as Database
  participant T as Telegram
  actor S as Petugas
  actor V as Supervisor
  alt Petugas menekan Tidak Bisa
    S->>T: Tidak Bisa
    T->>W: Webhook berisi tombol yang ditekan
  else Tidak ada jawaban sampai batas waktu
    C->>W: Jalankan pekerjaan yang jatuh tempo
  end
  W->>DB: Tutup penugasan, status Dieskalasi
  W->>T: Pesan eskalasi dan tombol nama petugas
  T->>V: Eskalasi tiket
  V->>T: Pilih petugas
  T->>W: Webhook berisi petugas yang dipilih
  W->>DB: Penugasan baru
  W->>T: Pesan tugas dengan batas waktu baru`, "Sequence diagram eskalasi. Supervisor juga dapat menugaskan ulang dari dashboard.")}
<h3>4.4 Class diagram</h3>
${mm(`classDiagram
  direction LR
  class Area {
    +id
    +name
  }
  class Toilet {
    +building
    +floor
    +kind
    +label
    +qr_token
    +is_active
  }
  class Staff {
    +name
    +phone
    +telegram_chat_id
    +is_active
  }
  class Supervisor {
    +name
    +email
    +password_hash
    +telegram_chat_id
  }
  class Ticket {
    +number
    +description
    +status
    +issue_categories
    +task_suggestion
    +version
    +submit()
    +reject()
    +markDuplicate()
    +recordValidation()
    +assign()
    +escalate()
  }
  class Assignment {
    +status
    +notified_at
    +deadline_at
    +accepted_at
    +recordNotified()
    +accept()
    +decline()
    +expire()
    +resolve()
  }
  class TicketEvent {
    +kind
    +actor
    +status_after
    +at
  }
  class Photo {
    +sha256
    +width
    +height
  }
  Area "1" --> "*" Toilet
  Area "*" -- "*" Staff : wilayah kerja
  Toilet "1" --> "*" Ticket
  Ticket "1" *-- "*" Assignment
  Ticket "1" *-- "*" TicketEvent
  Ticket "0..1" --> "*" Ticket : induk duplikat
  Ticket "*" --> "1..2" Photo : laporan dan bukti
  Staff "1" --> "*" Assignment
  Supervisor "0..1" --> "*" Assignment : menugaskan`, "Class diagram konseptual. Di kode, operasi Ticket dan Assignment berada dalam satu modul, yaitu objek tickets di domain.ts.", true)}
<h3>4.5 State machine diagram</h3>
${mm(`stateDiagram-v2
  state "Menunggu Petugas" as Menunggu_Petugas
  [*] --> Divalidasi: laporan dikirim
  Divalidasi --> Ditolak: tidak sesuai
  Divalidasi --> Duplikat: sama dengan tiket aktif
  Divalidasi --> Menunggu_Petugas: valid
  Divalidasi --> Dieskalasi: tidak ada petugas terhubung
  Menunggu_Petugas --> Dikerjakan: Saya Kerjakan
  Menunggu_Petugas --> Dieskalasi: ditolak, lewat waktu, atau pesan gagal
  Dieskalasi --> Menunggu_Petugas: ditugaskan ulang
  Dikerjakan --> Selesai: foto bukti diterima
  Ditolak --> [*]
  Duplikat --> [*]
  Selesai --> [*]`, "State machine tiket.")}
<h3>4.6 Deployment diagram</h3>
${fig(deployment(), "Deployment diagram. Satu Worker menjalankan seluruh sistem. API-nya aplikasi Express yang berjalan di dalam Worker.", true)}`;

const teknis = () => `
<h3>5.1 Teknologi</h3>
${table(["Bagian", "Teknologi", "Kegunaan"], [
  ["Bahasa", "TypeScript 7", "Frontend dan backend"], ["Frontend", "React 19, Vite 8, Tailwind CSS 4", "Antarmuka web"], ["Navigasi dan data", "TanStack Router, TanStack Query", "Halaman dan pengambilan data"],
  ["QR dan luring", "jsQR, uqr, idb-keyval", "Memindai QR, membuat QR, menyimpan laporan di ponsel"], ["Backend", "Express 5 di Cloudflare Workers, Cron Triggers", "API, webhook, dan pekerjaan terjadwal"], ["Data", "Cloudflare D1 dan R2", "Database SQLite dan penyimpanan foto"],
  ["AI", "Google Gemini (gemini-3.5-flash-lite, cadangan gemini-3.5-flash)", "Validasi laporan dan saran tugas"], ["Pesan", "Telegram Bot API", "Tugas dan eskalasi"], ["Email", "Resend", "Rekap bulanan"], ["Pengujian", "Vitest dan Wrangler", "Tes otomatis dan rilis"],
])}
<h3>5.2 Struktur kode</h3>
${table(["Lokasi", "Isi"], [
  ["<code>app/src/web/routes</code>", "Halaman web"], ["<code>app/src/web/features</code>", "Formulir laporan (report) dan halaman supervisor (admin)"], ["<code>app/src/web/components/ui</code>", "Komponen tampilan bersama: tombol, isian, panel"],
  ["<code>app/src/server/domain</code>", "Aturan status tiket dan validasi data, tanpa akses database"], ["<code>app/src/server/application</code>", "Alur bisnis: laporan, pemeriksaan AI, penugasan, rekap, akun"], ["<code>app/src/server/infrastructure</code>", "Database D1, Gemini, Telegram, dan Resend"], ["<code>app/src/server/http</code>", "Aplikasi Express: rute API, sesi, dan webhook Telegram"], ["<code>app/src/server/main.ts</code>", "Merangkai semuanya, termasuk cron"],
  ["<code>app/database</code>", "Skema database (migrations) dan data awal kampus (seeds)"], ["<code>docs</code>", "Arsitektur, panduan rilis, catatan keputusan, dan dokumen ini (tampil di /docs)"],
])}
<h3>5.3 Rancangan database</h3>
${mm(`erDiagram
  areas ||--o{ toilets : memiliki
  areas ||--o{ staff_areas : dicakup
  staff ||--o{ staff_areas : bertugas
  toilets ||--o{ tickets : dilaporkan
  tickets ||--o{ assignments : ditugaskan
  staff ||--o{ assignments : menerima
  tickets ||--o{ ticket_events : riwayat
  tickets ||--o{ prompts : pesan
  photos ||--o{ tickets : foto
  supervisors ||--o{ sessions : login
  supervisors |o--o{ assignments : menugaskan
  supervisors |o--o{ settings_revisions : mengubah
  tickets {
    text id PK
    text number UK
    text toilet_id FK
    text report_photo_id FK
    text proof_photo_id FK
    text parent_ticket_id FK
    text current_assignment_id FK
    text status
    int version
  }
  assignments {
    text id PK
    text ticket_id FK
    text staff_id FK
    text assigned_by FK
    text status
    text deadline_at
  }
  toilets {
    text id PK
    text area_id FK
    text building
    int floor
    text kind
    text qr_token UK
  }
  staff {
    text id PK
    text name
    text telegram_chat_id
    int is_active
  }
  supervisors {
    text id PK
    text email UK
    text password_hash
    text telegram_chat_id
  }`, "Entity relationship diagram. Hanya kolom utama yang ditampilkan.", true)}
${table(["Tabel", "Isi", "Kolom penting"], [
  ["areas", "Wilayah kerja", "name"], ["toilets", "Lokasi toilet", "area_id, building, floor, kind, label, qr_token, is_active"], ["staff", "Petugas", "name, whatsapp (nomor HP), telegram_chat_id, is_active"], ["staff_areas", "Hubungan petugas dan area", "staff_id, area_id"],
  ["supervisors", "Akun supervisor", "name, email, whatsapp (nomor HP), password_hash, telegram_chat_id"], ["sessions", "Sesi login", "token_hash, supervisor_id, expires_at"], ["photos", "Data foto, filenya di R2", "storage_key, sha256, width, height, size_bytes"],
  ["tickets", "Laporan dan statusnya", "number, status, escalation_reason, issue_categories, task_suggestion, created_at, accepted_at, resolved_at"], ["assignments", "Setiap penugasan", "staff_id, assigned_by, status, notified_at, deadline_at, accepted_at, closed_at"], ["ticket_events", "Riwayat permanen", "kind, actor_type, status_after, data, created_at"],
  ["prompts", "Pesan Telegram bertombol", "message_id, ticket_id, options, answered_at"], ["settings_revisions", "Revisi aturan", "value, created_by, created_at"], ["jobs", "Antrean pekerjaan", "kind, payload, run_at, attempts, last_error"], ["rate_limits, counters", "Pembatasan permintaan dan nomor tiket", "key, count, reset_at; name, value"],
])}
<h3>5.4 Daftar API</h3>
${p("Semua alamat diawali <code>/api/v1</code>, kecuali pemeriksaan kesehatan di <code>/api/health</code> dan <code>/api/ready</code>.")}
${table(["Metode", "Alamat", "Kegunaan", "Akses"], [
  ["GET", "<code>/toilets</code>, <code>/toilets/{qr}</code>", "Daftar lokasi, atau satu lokasi dari QR", "Publik"], ["POST", "<code>/reports</code>, <code>/toilets/{qr}/reports</code>", "Mengirim laporan", "Publik, dibatasi"], ["GET", "<code>/reports/{nomor}</code>, <code>/reports/{nomor}/photo</code>", "Status laporan; foto, deskripsi, dan saran tugas hanya untuk perangkat pelapor (header <code>x-device-id</code>)", "Publik"],
  ["GET", "<code>/tasks/{token}</code>, <code>/tasks/{token}/photo</code>", "Detail tugas dan foto laporan", "Tautan tugas"], ["POST", "<code>/tasks/{token}/accept</code>, <code>/tasks/{token}/proof</code>", "Menerima tugas, mengirim bukti", "Tautan tugas"], ["POST", "<code>/webhooks/telegram</code>", "Menerima tombol dan Start dari Telegram", "Header rahasia"],
  ["POST", "<code>/admin/auth/register</code>, <code>/login</code>, <code>/logout</code>", "Akun dan sesi", "Kode daftar, atau login"], ["GET", "<code>/admin/me</code>, <code>/admin/summary</code>", "Profil dan ringkasan", "Supervisor"], ["GET", "<code>/admin/tickets</code>, <code>/admin/tickets/{id}</code>", "Daftar dan detail tiket", "Supervisor"], ["POST", "<code>/admin/tickets/{id}/reassign</code>", "Menugaskan ulang", "Supervisor"],
  ["GET", "<code>/admin/photos/{id}</code>", "Foto laporan dan bukti", "Supervisor"], ["GET", "<code>/admin/recap</code>, <code>/admin/recap/export</code>", "Rekap dan Excel", "Supervisor"], ["GET, POST, PUT", "<code>/admin/areas</code>, <code>/admin/toilets</code>, <code>/admin/staff</code>", "Mengelola data", "Supervisor"], ["POST", "<code>/admin/toilets/{id}/rotate-qr</code>", "Mengganti QR", "Supervisor"],
  ["DELETE", "<code>/admin/staff/{id}/telegram</code>, <code>/admin/me/telegram</code>", "Memutuskan Telegram", "Supervisor"], ["GET, PUT", "<code>/admin/settings</code>", "Aturan operasional", "Supervisor"],
])}
<h3>5.5 Pekerjaan di latar belakang</h3>
${p("Setiap perubahan status menyimpan pekerjaan lanjutannya dalam transaksi yang sama, sehingga pesan tidak hilang jika layanan luar terganggu. Pekerjaan dijalankan segera setelah permintaan, dan sisanya oleh cron setiap menit. Pekerjaan yang gagal dicoba lagi, secara bawaan sampai 8 kali.")}
${table(["Pekerjaan", "Fungsi"], [["validate_ticket", "Memvalidasi laporan dengan AI"], ["notify_assignment", "Mengirim tugas ke petugas"], ["expire_assignment", "Mengeskalasi tugas yang melewati batas waktu"], ["notify_escalation", "Mengirim eskalasi ke supervisor yang terhubung"], ["send_accepted_message", "Mengirim tautan foto bukti"], ["send_monthly_report", "Membuat satu pekerjaan email per supervisor, masing-masing sampai 12 percobaan"]])}
<h3>5.6 Keamanan dan privasi</h3>
${ul("Kata sandi disimpan sebagai hash PBKDF2-SHA256 dengan 100.000 putaran dan salt per akun.", "Cookie sesi tidak dapat dibaca skrip. Database hanya menyimpan hash tokennya.", "Tautan tugas dan link Telegram memakai tanda tangan HMAC, sehingga tidak dapat ditebak atau diubah.", "Webhook Telegram ditolak tanpa header rahasia yang benar.", "Laporan dibatasi 5 per jam per ponsel (dapat diatur) dan 60 per jam per alamat IP. Login dibatasi 10 kali per email dan 30 kali per IP setiap 15 menit.", "Metadata foto, termasuk lokasi GPS, dihapus sebelum disimpan.", "Foto hanya dapat dibuka supervisor, atau petugas lewat tautan tugasnya.", "Foto dan teks keluhan dikirim ke Google Gemini untuk diperiksa. Nama dan kontak pelapor tidak diminta.")}
<h3>5.7 Konfigurasi</h3>
${table(["Nama", "Jenis", "Kegunaan"], [["APP_SECRET", "Rahasia", "Menandatangani tautan. Mengubahnya membatalkan semua tautan lama"], ["GEMINI_API_KEYS", "Rahasia", "Kunci Gemini, dipakai berurutan jika kuota habis"], ["SUPERVISOR_SIGNUP_CODE", "Rahasia", "Kode pendaftaran supervisor. Hapus untuk menutup pendaftaran"], ["TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET", "Rahasia", "Bot dan webhook Telegram"], ["RESEND_API_KEY, MAIL_FROM", "Rahasia", "Pengiriman email"], ["PUBLIC_BASE_URL, GEMINI_MODEL, TELEGRAM_BOT_USERNAME", "Biasa", "Ada di wrangler.jsonc"]])}
${p("Nilai rahasia disimpan di Cloudflare dan di file <code>.dev.vars</code> yang tidak masuk Git. Jangan menuliskannya di dokumen, chat, atau kode.")}
<h3>5.8 Menjalankan dan merilis</h3>
<pre class="code">cd app
npm ci                     # pasang dependensi
npm run db:migrate:local   # siapkan database lokal
npm run dev:api            # API di port 8787
npm run dev                # web, jalankan di terminal lain
npx tsc -b && npm test     # periksa tipe dan jalankan tes
npm run deploy             # build, migrasi database, rilis
npx wrangler secret put NAMA_RAHASIA</pre>
${p("Setelah rilis, buka <code>https://kato.yvrtz.workers.dev/api/ready</code>. Jawabannya harus <code>ready</code>. Langkah pemasangan dari awal ada di <code>docs/deployment.md</code>.")}
<h3>5.9 Mengatasi gangguan</h3>
${table(["Gejala", "Kemungkinan penyebab", "Tindakan"], [
  ["Petugas tidak menerima tugas", "Telegram belum terhubung, petugas nonaktif, atau areanya berbeda", "Periksa Manajemen, bagian Petugas, lalu kirim ulang link"],
  ["Supervisor tidak menerima eskalasi", "Telegram supervisor belum terhubung", "Hubungkan dari Manajemen, bagian Pengaturan. Pesan lama tidak dikirim ulang, jadi tangani tiketnya dari dashboard"],
  ["Email rekap gagal dengan kode 403", "Alamat tujuan bukan pemilik akun Resend", "Samakan emailnya, atau verifikasi domain di Resend"],
  ["Laporan masuk tanpa saran AI", "Kunci Gemini salah atau kuotanya habis", "Periksa log, lalu perbarui GEMINI_API_KEYS"],
  ["wrangler: Required Worker name missing", "Perintah dijalankan di folder yang salah", "Jalankan dari folder app"],
])}`;

const panduan = () => `
${p("Alamat KATO: <code>https://kato.yvrtz.workers.dev</code>. Gambar di bab ini memakai data contoh. Foto pada kartu tiket: Acabashi, Wikimedia Commons, CC BY-SA 4.0.")}
<h3>6.1 Untuk pelapor</h3>
${ol("Pindai QR di pintu toilet dengan kamera ponsel. Tanpa QR, buka alamat KATO, tekan <b>Laporkan keluhan</b>, lalu <b>Pilih lokasi manual</b>.", "Periksa lokasinya, lalu tulis masalah yang Anda lihat, minimal 15 karakter. Pilihan <b>Laporan cepat</b> dapat mengisinya untuk Anda.", "Ambil foto yang terang dan memperlihatkan area toilet. Izinkan kamera jika diminta. Foto yang terlalu gelap tidak dapat dipakai: nyalakan lampu atau senter, lalu foto ulang.", "Tekan <b>Kirim laporan</b>. Simpan halaman yang muncul untuk memantau nomor laporan Anda.")}
<div class="shots">${shot("beranda", "Halaman awal")}${shot("lapor", "Memilih cara menentukan lokasi")}${shot("formulir", "Formulir dengan lokasi terisi")}${shot("status", "Halaman status laporan")}</div>
${table(["Status", "Artinya"], [["Divalidasi", "Laporan sedang diperiksa"], ["Ditolak", "Foto atau keluhan tidak sesuai. Baca alasannya, lalu kirim laporan baru"], ["Duplikat", "Masalah yang sama sudah dilaporkan. Buka nomor tiket yang ditampilkan"], ["Menunggu Petugas", "Tugas sudah diberikan ke petugas"], ["Dieskalasi", "Supervisor sedang menunjuk petugas"], ["Dikerjakan", "Petugas sedang menangani"], ["Selesai", "Petugas sudah mengirim foto bukti"]])}
<h3>6.2 Untuk petugas</h3>
<h4>Sekali di awal</h4>
${ol("Pasang Telegram di ponsel.", "Buka link pribadi yang dikirim supervisor. Jangan bagikan link itu.", "Tekan <b>Start</b>. Bot akan memberi tahu bahwa Anda sudah terhubung.", "Tekan tombol <b>Bagikan nomor HP</b> yang muncul di bawah chat, lalu setujui. Nomor HP Anda di KATO diganti dengan nomor Telegram tersebut. Hanya nomor milik akun Telegram Anda sendiri yang diterima.")}
<h4>Saat ada tugas</h4>
${ol("Baca lokasi, masalah, dan saran tugas di pesan bot. Saran tugas dibuat AI dari foto dan keluhan pelapor, jadi tetap periksa kondisi toilet.", "Tekan <b>Saya Kerjakan</b> dalam 10 menit. Jika berhalangan, tekan <b>Tidak Bisa</b> agar supervisor menunjuk orang lain.", "Bersihkan toilet, lalu buka link yang dikirim bot.", "Tekan <b>Ambil foto bukti</b> dan foto dari sudut yang mirip foto pelapor.", "Tekan <b>Foto ulang</b> jika kurang jelas, atau <b>Kirim foto</b> jika sudah baik. Tugas selesai saat muncul tulisan <b>Laporan terselesaikan</b>.")}
${p("Jika pengiriman foto gagal karena sinyal, jangan tutup halaman. Cari sinyal, lalu tekan <b>Kirim foto</b> lagi.")}
<h3>6.3 Untuk supervisor</h3>
<h4>Persiapan</h4>
${ol("Daftar dengan kode pendaftaran dari administrator, lalu masuk lewat <b>Masuk manajemen</b>.", "Buka <b>Manajemen</b>, bagian <b>Pengaturan</b>, tekan <b>Hubungkan Telegram</b>, lalu tekan Start.", "Di bagian <b>Area</b>, <b>Toilet & QR</b>, dan <b>Petugas</b>, pastikan datanya benar. Area dibagi per lantai, misalnya Gedung A – Isola Lt. 2. Saat menambah atau mengubah petugas, pilih lantainya per gedung, atau tekan <b>Semua lantai</b>. Satu petugas boleh memegang beberapa gedung dan lantai.", "Cetak QR dan tempel di pintu toilet yang sesuai.", "Untuk setiap petugas, tekan <b>Salin link</b> dan kirim link itu hanya ke petugas tersebut.")}
<h4>Pekerjaan sehari-hari</h4>
${table(["Keperluan", "Langkah"], [
  ["Menangani eskalasi", "Tekan nama petugas di pesan Telegram. Atau buka tiket di bagian Perlu keputusan, lihat foto dan saran untuk petugas, pilih petugas, lalu tugaskan ulang"], ["Mencari laporan", "Dashboard, bagian Keluhan. Saring menurut status, gedung, atau tanggal"], ["Melihat kinerja petugas", "Dashboard, bagian Kinerja petugas"], ["Membuat rekap", "Rekap, pilih Harian, Mingguan, atau Bulanan, tentukan tanggal, lalu tekan Unduh Excel"],
  ["Petugas berhenti atau cuti", "Manajemen, bagian Petugas, tekan Nonaktifkan"], ["Petugas ganti akun Telegram atau nomor", "Tekan Putuskan, lalu kirim link lagi. Setelah petugas membagikan nomornya di Telegram, nomor HP di daftar petugas ikut berganti"], ["QR rusak atau disalahgunakan", "QR rusak: Cetak QR. Disalahgunakan: Ganti QR, lalu ganti stikernya karena QR lama langsung mati"], ["Mengubah batas waktu atau isi pesan", "Manajemen, bagian Pengaturan"],
])}
<div class="shots">${shot("dashboard", "Dashboard dan tiket yang perlu keputusan")}${shot("rekap", "Rekap dan unduh Excel")}${shot("petugas", "Daftar petugas dan link Telegram")}${shot("area-petugas", "Memilih area tugas per gedung dan lantai")}${shot("pengaturan", "Menghubungkan Telegram supervisor")}</div>
<h3>6.4 Pertanyaan umum</h3>
${table(["Pertanyaan", "Jawaban"], [
  ["Apakah pelapor perlu akun?", "Tidak. Nama dan nomor pelapor juga tidak diminta."], ["Mengapa laporan ditolak?", "Foto hitam atau terlalu gelap, sangat buram sampai tidak dapat dikenali, atau jelas bukan foto toilet (layar, swafoto, dokumen). Foto bagian toilet mana pun diterima, walaupun masalahnya tidak terlihat jelas."], ["Apa itu saran untuk petugas?", "Dua kalimat dari AI: yang terlihat di foto, lalu yang perlu dikerjakan. Tampil di pesan tugas dan dashboard. Saran ini bukan perintah wajib."], ["Bagaimana jika tidak ada sinyal?", "Laporan disimpan di ponsel dan dikirim saat KATO terbuka dengan koneksi yang sudah pulih."], ["Kamera tidak terbuka?", "Ikuti langkah izin kamera di layar, atau tekan Pakai kamera bawaan ponsel."], ["Mengapa bot tidak bisa langsung mengirim pesan ke petugas?", "Telegram mewajibkan setiap orang menekan Start lebih dulu."], ["Siapa yang menerima email rekap?", "Semua akun supervisor. Selama belum ada domain sendiri, yang sampai hanya ke pemilik akun Resend."],
])}`;

const L = "Lulus";
const uji = () => `
<h3>7.1 Ringkasan hasil</h3>
${table(["Jenis pengujian", "Cakupan", "Hasil per 14 Desember 2026"], [["Tes unit", "14 kasus: aturan, keamanan, format, antrean luring", "14 lulus"], ["Tes integrasi API", "23 kasus lewat API dengan database lokal. Gemini, Telegram, dan Resend disimulasikan", "23 lulus"], ["Uji coba di sistem yang berjalan", "10 pemeriksaan", "9 lulus, 1 gagal (email rekap ke alamat lain)"], ["Uji penerimaan pengguna (UAT)", "12 skenario disiapkan", "Belum dilakukan"], ["Uji beban, keamanan independen, dan banyak perangkat", "Belum disiapkan", "Belum dilakukan"]])}
<h3>7.2 Lingkungan dan cara menjalankan</h3>
${p("Tes otomatis memakai Vitest. Tes integrasi menjalankan Worker dengan D1 dan R2 lokal; API Express-nya dilayani server Node lokal sebagai pengganti jembatan Cloudflare. Jalankan <code>npm test</code> dari folder <code>app</code>. Langkah, data uji, dan hasil setiap skenario ada di bab 8.")}
<h3>7.3 Tes unit</h3>
${table(["ID", "Yang diuji", "Terkait", "Hasil"], [
  ["TU-01", "Membaca token dari tautan QR", "BR-01", L], ["TU-02", "Menolak QR yang bukan tautan laporan", "BR-02", L], ["TU-03", "Format nomor HP Indonesia", "BR-29", L], ["TU-04", "Menyimpan laporan saat jaringan putus", "BR-32", L], ["TU-05", "Tidak mengantrekan laporan yang ditolak server", "BR-32", L], ["TU-06", "Mengirim antrean berurutan dan berhenti saat jaringan putus lagi", "BR-32", L],
  ["TU-07", "Hash dan verifikasi kata sandi", "BR-05", L], ["TU-08", "Menolak tautan tugas yang diubah", "BR-07", L], ["TU-09", "Periode rekap mengikuti WIB dan pergantian tahun", "BR-27", L], ["TU-10", "Mengisi template pesan dan membedakan nama yang sama", "BR-16, BR-18", L], ["TU-11", "Mengamankan teks pesan Telegram dan mengabaikan grup", "BR-16", L], ["TU-12", "Menolak penerimaan setelah batas waktu", "BR-17", L], ["TU-13", "Menolak file bukan JPEG dan foto terlalu kecil", "BR-09", L], ["TU-14", "Checksum file Excel benar", "BR-27", L],
])}
<h3>7.4 Tes integrasi</h3>
${table(["ID", "Yang diuji", "Terkait", "Hasil"], [
  ["TI-01", "Web dan pemeriksaan kesehatan merespons", "Ketersediaan", L], ["TI-02", "Pendaftaran supervisor dan penolakan orang luar", "BR-05, BR-06", L], ["TI-03", "Mengelola area, toilet, dan petugas", "FR-15, BR-29", L], ["TI-04", "Telegram hanya terhubung lewat link pribadi dan webhook yang sah. Nomor HP diganti hanya dengan kontak milik pengirim", "FR-06, BR-29", L], ["TI-05", "Laporan divalidasi lalu petugas diberi tahu", "FR-01 sampai FR-06", L], ["TI-06", "Metadata foto dihapus", "BR-31", L], ["TI-07", "Menerima tugas dari tombol lalu selesai dengan foto bukti", "FR-09 sampai FR-11", L],
  ["TI-08", "Ringkasan dashboard dan ekspor rekap", "FR-13, FR-14", L], ["TI-09", "Tugas diberikan ke petugas area lain saat area tidak punya petugas yang terhubung", "BR-15", L], ["TI-10", "Tugas yang ditolak diteruskan satu kali dari tombol supervisor", "FR-08, BR-18", L], ["TI-11", "Eskalasi dan pemutusan saat petugas memblokir bot", "FR-07", L], ["TI-12", "Laporan dengan lokasi manual, tanpa membocorkan token QR", "BR-03, BR-04", L], ["TI-13", "Email rekap terpisah, satu alamat gagal tidak menghalangi yang lain", "FR-12, BR-28", L],
  ["TI-14", "Laporan tidak lengkap dan batas 5 laporan per ponsel", "BR-08, BR-09", L], ["TI-15", "Foto hitam atau bukan toilet ditolak, foto toilet diterima, duplikat ditautkan", "BR-12, BR-13", L], ["TI-16", "Pembagian tugas dan bukti sebelum tugas diterima", "BR-15, BR-19", L], ["TI-17", "Eskalasi karena batas waktu dan penugasan ulang dari dashboard", "FR-07, FR-08", L], ["TI-18", "Pindah ke model cadangan saat model utama sibuk", "FR-04", L], ["TI-19", "Laporan diterima tanpa AI saat AI terus gagal", "BR-11", L], ["TI-20", "Riwayat tidak dapat diubah atau dihapus", "BR-25", L], ["TI-21", "QR lama dan toilet nonaktif", "BR-01, BR-02", L], ["TI-22", "Petugas nonaktif dan perubahan pengaturan", "BR-29, BR-30", L], ["TI-23", "Validasi akun, batas login, dan akhir sesi", "BR-05", L],
])}
<h3>7.5 Uji coba di sistem yang berjalan</h3>
${p("Dilakukan 9–10 Desember 2026. KTO-000003 sampai KTO-000005 dimasukkan langsung ke database setelah tahap AI, sehingga hanya menguji pengiriman pesan dan eskalasi.")}
${table(["ID", "Skenario", "Hasil yang diamati", "Hasil"], [
  ["UC-P01", "Laporan dengan foto layar komputer", "KTO-000001 ditolak AI dengan alasan", L], ["UC-P02", "Laporan dengan foto terlalu gelap", "KTO-000002 ditolak AI dengan alasan", L], ["UC-P03", "Tiket tanpa petugas yang terhubung", "Eskalasi KTO-000003 terkirim ke Telegram supervisor", L], ["UC-P04", "Tugas ke petugas yang terhubung", "Pesan KTO-000004 dan KTO-000005 diterima Telegram", L], ["UC-P05", "Tugas ditolak dengan Tidak Bisa", "KTO-000004 menjadi Dieskalasi dengan alasan ditolak", L],
  ["UC-P06", "Tugas tidak dijawab 10 menit", "KTO-000005 menjadi Dieskalasi dengan alasan batas waktu", L], ["UC-P07", "Webhook tanpa header rahasia", "Ditolak dengan kode 401", L], ["UC-P08", "Rekap ke alamat di luar akun Resend", "Ditolak Resend dengan kode 403, email tidak sampai", "Gagal"], ["UC-P09", "Rekap Desember ke pemilik akun Resend", "Diterima Resend pada percobaan pertama", L], ["UC-P10", "Pemeriksaan setelah rilis", "Alamat /api/ready menjawab 200", L],
].map(([id, ...r]) => [id.replace("UC-P", "UP-"), ...r]))}
<h3>7.6 Temuan</h3>
${table(["Temuan", "Status"], [
  ["Layar putih pada tab lama setelah rilis", "Diperbaiki: halaman memuat ulang sendiri satu kali"], ["Satu alamat email yang ditolak menggagalkan rekap semua supervisor", "Diperbaiki: email dikirim terpisah"], ["KTO-000004 dieskalasi saat tidak ada supervisor yang terhubung, sehingga tidak ada yang menerima pesan", "Terbuka: hubungkan Telegram supervisor"], ["Email rekap tidak sampai ke alamat selain pemilik akun Resend", "Terbuka: verifikasi domain sendiri di Resend"], ["Keluhan toilet gelap ditolak karena fotonya gelap", "Terbuka: perlu keputusan aturan"], ["Foto bukti belum dikirim ulang otomatis saat koneksi putus", "Terbuka"], ["Alur lengkap dari laporan pengguna sampai foto bukti belum pernah dicoba di sistem yang berjalan", "Terbuka: lakukan saat UAT"],
])}
<h3>7.7 Lembar uji penerimaan pengguna (UAT)</h3>
${p("Isi bersama perwakilan pelapor, petugas, dan supervisor. Kolom hasil sengaja dikosongkan karena UAT belum dilakukan.")}
<div class="uat">${table(["ID", "Peran", "Skenario", "Hasil yang diharapkan", "Lulus/Gagal", "Catatan"], [
  ["UAT-01", "Pelapor", "Memindai QR", "Formulir terbuka dengan lokasi yang benar"], ["UAT-02", "Pelapor", "Memilih lokasi manual", "Lokasi yang dipilih tampil di formulir"], ["UAT-03", "Pelapor", "Mengirim tanpa foto atau keluhan terlalu pendek", "Formulir menunjukkan yang perlu dilengkapi"], ["UAT-04", "Pelapor", "Mengirim foto toilet yang terang dan keluhan yang sesuai", "Nomor tiket muncul dan laporan diteruskan"], ["UAT-05", "Pelapor", "Mengirim masalah yang sama dua kali", "Laporan kedua ditautkan ke tiket pertama"], ["UAT-06", "Pelapor", "Mengirim saat mode pesawat, lalu menyalakan koneksi", "Laporan terkirim tanpa diisi ulang"],
  ["UAT-07", "Petugas", "Menghubungkan Telegram dari link pribadi", "Bot mengonfirmasi dan status menjadi terhubung"], ["UAT-08", "Petugas", "Menerima tugas, membersihkan, mengirim foto bukti", "Tiket menjadi Selesai"], ["UAT-09", "Petugas", "Menekan Tidak Bisa", "Supervisor menerima eskalasi di Telegram"], ["UAT-10", "Supervisor", "Menugaskan ulang dari Telegram dan dari dashboard", "Petugas terpilih menerima tugas"], ["UAT-11", "Supervisor", "Membuat rekap mingguan dan mengunduh Excel", "Angka di Excel sama dengan di layar"], ["UAT-12", "Supervisor", "Menambah petugas dan toilet, lalu mencetak QR", "QR baru membuka lokasi yang benar"],
].map((r) => [...r, "", ""]))}</div>
${table(["Persetujuan", "Nama", "Tanggal", "Tanda tangan"], [["Perwakilan pelapor", "", "", ""], ["Perwakilan petugas", "", "", ""], ["Supervisor kebersihan", "", "", ""], ["Tim pengembang", "", "", ""]])}`;

const count = (rows, key, value) => rows.filter((r) => r[key] === value).length;
const kasus = () => `
${p(`Ada ${allCases.length} test case: ${count(allCases, "status", "Lulus")} lulus, ${count(allCases, "status", "Gagal")} gagal, dan ${count(allCases, "status", "Belum diuji")} belum diuji. Hasil dicatat per 10 Desember 2026.`)}
<h3>8.1 Cara membaca</h3>
${ul("Otomatis: dijalankan oleh tes di kode, sebagian besar lewat API dengan database lokal. Jawaban Gemini, Telegram, dan Resend disimulasikan. Langkah ditulis dari sisi pengguna, sehingga tampilan layarnya tetap perlu dicek saat UAT.", "Sistem berjalan: diamati langsung di KATO yang sudah dirilis.", "Manual: perlu ponsel, printer, atau layanan sungguhan. Hasil aktualnya kosong karena belum dijalankan.", "Kode 200, 201, dan 204 berarti berhasil. Kode 401 berarti perlu login, 404 tidak ditemukan, 409 tidak sesuai urutan, 410 tidak berlaku lagi, 422 data ditolak, dan 429 terlalu sering.")}
<h3>8.2 Ringkasan per modul</h3>
${table(["Modul", "Jumlah", "Lulus", "Gagal", "Belum diuji"], [...testCases.map((m) => [m.name, m.rows]), ["Total", allCases]].map(([name, rows]) => [name, rows.length, ...["Lulus", "Gagal", "Belum diuji"].map((s) => count(rows, "status", s))]))}
${testCases.map((m, i) => `<h3>8.${i + 3} ${m.name}</h3><div class="kasus">${table(["ID", "Skenario", "Kondisi awal", "Langkah", "Data uji", "Hasil yang diharapkan", "Hasil aktual", "Status"], m.rows.map((r) => [`<span class="id">${r.id}</span><small>${r.req}</small>`, r.scenario, r.before, `<ol>${r.steps.map((s) => `<li>${s}</li>`).join("")}</ol>`, r.data, r.expected, r.actual, `${cell(r.status)}<small>${r.method}</small>`]))}</div>`).join("")}`;


// Prices checked 15 Desember 2026; the sources are listed in 9.6.
const KURS = 18421;
const PPN = 0.11;
const rp = (n) => `Rp${Math.round(n).toLocaleString("id-ID")}`;
const usd = (n) => n * KURS;
const LOADS = [["Normal", 10], ["Ramai", 30]];
const WA_PER_REPORT = 1.4; // one task to the PIC, plus 20% escalated to two supervisors
const WA_RATE = 356.65; // Meta IDR rate card, utility, Indonesia
const GEMINI_PER_REPORT = (3000 * 0.3 + 1000 * 2.5) / 1e6; // USD: 3k input incl. photo, 1k output incl. thinking
const cost = {
  workers: () => usd(5),
  gemini: (reports) => usd(GEMINI_PER_REPORT * reports),
  whatsapp: (reports) => reports * WA_PER_REPORT * WA_RATE,
  vps: () => 209000,
  backup: () => 20 * 1500,
  domain: () => 209000 / 12,
};
const withTax = (n) => n * (1 + PPN);
const scenarios = {
  "A. Cloudflare + Telegram (saat ini)": (r) => [cost.workers(), cost.gemini(r)],
  "B. Cloudflare + WhatsApp": (r) => [cost.workers(), cost.gemini(r), cost.whatsapp(r)],
  "C. VPS + Telegram": (r) => [cost.vps(), cost.backup(), cost.domain(), cost.gemini(r)],
  "D. VPS + WhatsApp": (r) => [cost.vps(), cost.backup(), cost.domain(), cost.gemini(r), cost.whatsapp(r)],
};
const monthly = (name, perDay) => withTax(scenarios[name](perDay * 30).reduce((a, b) => a + b, 0));

const rab = () => `
${p("RAB ini menghitung biaya operasional bulanan KATO untuk empat pilihan: tetap di Cloudflare atau pindah ke VPS, dan memakai Telegram (saat ini) atau WhatsApp untuk pesan ke petugas. Biaya pengembangan dan tenaga kerja tidak dihitung.")}
<h3>9.1 Dasar perhitungan</h3>
${table(["Asumsi", "Nilai", "Keterangan"], [
  ["Kurs", `${rp(KURS)} per USD`, "JISDOR Bank Indonesia, 14 Desember 2026"],
  ["Pajak", "PPN 11%", "Ditambahkan ke semua biaya, termasuk layanan luar negeri (PPN PMSE)"],
  ["Laporan per bulan", LOADS.map(([n, d]) => `${n}: ${d * 30}`).join(", "), "Normal 10 laporan per hari, ramai 30 laporan per hari, untuk 46 toilet"],
  ["Pesan WhatsApp berbayar", "1,4 per laporan", "1 pesan tugas ke PIC, ditambah 20% laporan dieskalasi ke 2 supervisor"],
  ["Pemakaian AI", "3.000 token masuk dan 1.000 token keluar per laporan", "Foto, deskripsi, dan jawaban Gemini 3.5 Flash-Lite, termasuk token berpikir"],
  ["Foto", "± 0,3 MB per foto, 2 foto per laporan", "Foto laporan dan foto bukti, ± 2 GB per tahun pada beban normal"],
])}
<h3>9.2 Rincian biaya per komponen</h3>
${table(["Komponen", "Harga satuan", "Normal per bulan", "Ramai per bulan", "Catatan"], [
  ["Cloudflare Workers Paid", "USD 5 per bulan", rp(cost.workers()), rp(cost.workers()), "Sudah termasuk 10 juta request dan 30 juta ms CPU. D1 (5 GB) dan R2 (10 GB) masih dalam kuota gratis"],
  ["Gemini 3.5 Flash-Lite", "USD 0,30 per 1 juta token masuk, USD 2,50 per 1 juta token keluar", rp(cost.gemini(300)), rp(cost.gemini(900)), "Tier berbayar, agar data laporan tidak dipakai untuk melatih model"],
  ["Telegram Bot API", "Gratis", "Rp0", "Rp0", "Tanpa biaya per pesan"],
  ["WhatsApp Business Platform (Cloud API langsung dari Meta)", "Rp356,65 per pesan utilitas", rp(cost.whatsapp(300)), rp(cost.whatsapp(900)), "Pesan yang dikirim duluan oleh KATO memakai template berbayar. Balasan dalam 24 jam setelah petugas menekan tombol gratis sampai 1.000 pesan per bulan"],
  ["Resend (email rekap)", "Gratis sampai 3.000 email per bulan", "Rp0", "Rp0", "Rekap bulanan hanya beberapa email"],
  ["VPS Biznet Gio NEO Lite MS 4.2", "2 vCPU, 4 GB RAM, 60 GB SSD", rp(cost.vps()), rp(cost.vps()), "Harga Rp139.000 sampai Rp209.000 per bulan tergantung halaman; dihitung yang lebih tinggi"],
  ["Snapshot cadangan VPS", "Rp1.500 per GB", rp(cost.backup()), rp(cost.backup()), "Satu snapshot ± 20 GB"],
  ["Domain .com (khusus VPS)", "± Rp209.000 per tahun", rp(cost.domain()), rp(cost.domain()), "Cloudflare sudah memberi alamat workers.dev. VPS butuh domain untuk HTTPS dan webhook. SSL Let's Encrypt gratis"],
])}
<p>Angka di tabel ini belum termasuk PPN.</p>
<h3>9.3 Total per skenario (termasuk PPN 11%)</h3>
${table(["Skenario", "Normal per bulan", "Normal per tahun", "Ramai per bulan", "Ramai per tahun"],
  Object.keys(scenarios).map((name) => [name, rp(monthly(name, 10)), rp(monthly(name, 10) * 12), rp(monthly(name, 30)), rp(monthly(name, 30) * 12)]))}
<h3>9.4 Biaya awal dan hal yang perlu disiapkan</h3>
${table(["Pilihan", "Yang perlu disiapkan"], [
  ["WhatsApp", "Akun Meta Business yang terverifikasi atas nama UPI, nomor telepon khusus yang belum dipakai di aplikasi WhatsApp, template pesan yang disetujui Meta, dan metode pembayaran di akun Meta. Kode KATO saat ini memakai Telegram, jadi bagian pengiriman pesan dan tombol harus diganti ke WhatsApp Cloud API"],
  ["Penyedia WhatsApp pihak ketiga (BSP)", "Biasanya menambah biaya langganan di atas tarif Meta. Tidak dihitung di sini karena tarifnya berbeda per penyedia"],
  ["Gateway WhatsApp tidak resmi", "Tidak disarankan. Berisiko nomor diblokir WhatsApp dan tidak ada jaminan pesan terkirim"],
  ["VPS", "KATO dibangun untuk Cloudflare (D1, R2, Cron Triggers). Di VPS perlu diganti ke SQLite atau PostgreSQL, penyimpanan file, dan cron biasa, lalu ada pekerjaan rutin: pembaruan sistem operasi, cadangan, sertifikat, dan pemantauan server"],
])}
<h3>9.5 Rekomendasi</h3>
${p(
  `Pilihan termurah dan paling sedikit perawatan adalah skenario A, ${rp(monthly("A. Cloudflare + Telegram (saat ini)", 10))} per bulan pada beban normal. Paket gratis Cloudflare sebenarnya cukup untuk jumlah request KATO, tetapi batas CPU 10 ms per request bisa terlampaui saat memproses foto atau membuat Excel, jadi paket berbayar USD 5 lebih aman.`,
  `Jika petugas lebih mudah dijangkau lewat WhatsApp, skenario B menambah sekitar ${rp(withTax(cost.whatsapp(300)))} per bulan pada beban normal. Biayanya naik seiring jumlah laporan.`,
  "VPS lebih mahal, perlu domain dan perawatan server, dan butuh perubahan kode. VPS hanya masuk akal jika kampus mewajibkan server di dalam negeri atau sudah punya server sendiri.",
)}
<h3>9.6 Sumber harga</h3>
${table(["Komponen", "Sumber"], [
  ["WhatsApp", "developers.facebook.com/docs/whatsapp/pricing dan rate card IDR Meta (berlaku 1 Oktober 2026, tarif IDR Indonesia tidak berubah 1 Januari 2027)"],
  ["Cloudflare", "developers.cloudflare.com/workers/platform/pricing, /d1/platform/pricing, /r2/pricing"],
  ["Gemini", "aistudio.google.com/docs/pricing"],
  ["Resend", "resend.com/pricing"],
  ["VPS", "biznetgio.com/product/vps-linux dan biznetgio.com/pricelist"],
  ["Domain", "Daftar harga registrar Indonesia (Rumahweb, DomaiNesia), harga perpanjangan"],
  ["Kurs", "JISDOR Bank Indonesia, 14 Desember 2026"],
])}
<p>Harga bisa berubah. Periksa kembali di halaman resmi sebelum pengajuan anggaran.</p>`;

export const chapters = [
  ["prd", "PRD", "Kebutuhan produk (PRD)", prd], ["bpmn", "BPMN", "Proses bisnis (BPMN as-is dan to-be)", proses], ["dfd", "DFD", "Aliran data (DFD)", alir], ["uml", "UML", "Diagram UML", uml],
  ["teknis", "Teknis", "Dokumentasi teknis", teknis], ["panduan", "Panduan", "Panduan umum", panduan], ["pengujian", "Pengujian", "Dokumentasi pengujian", uji], ["testcase", "Test case", "Test case", kasus], ["rab", "RAB", "Rencana anggaran biaya (RAB)", rab],
].map(([id, short, title, body], i) => ({ id, short, title: `${i + 1}. ${title}`, body: body() }));
