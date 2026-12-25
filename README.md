# Kilau

Editor foto non-destruktif yang berjalan di browser dan bisa dipasang di iPhone sebagai aplikasi (PWA).
Semua pemrosesan dilakukan di GPU (WebGL2), foto asli tidak pernah diubah, dan editan disimpan di perangkat (IndexedDB).

## Fitur

- Impor banyak foto sekaligus dari galeri / Files, atau seret ke jendela (desktop)
- Format: JPEG, PNG, WebP, AVIF, GIF, BMP, HEIC/HEIF, TIFF, dan RAW kamera (DNG, CR2, CR3, NEF, ARW, RAF, ORF, RW2, PEF, SRW, dll.). HEIC dikonversi dengan libheif, TIFF dengan UTIF, RAW diproses dengan LibRaw (WebAssembly) memakai white balance kamera
- Cahaya: tombol Auto (atur nada otomatis), sakelar HDR + kekuatan (kompresi highlight/bayangan tanpa halo), Eksposur, Kontras, Highlight, Bayangan, Putih, Hitam
- Warna: sakelar Hitam-putih (pencampur warna mengatur nada abu-abunya, color grading jadi split-tone), white balance (Asli, Otomatis, Berawan, Teduh, Flash, Lampu pijar, Neon, Kustom) + pipet, Suhu, Rona, Vibrance, Saturasi
- Efek (sub-tab Efek / Glow / Detail): Kejelasan, Hilangkan Kabut, Vinyet, Grain; Glow dengan Jangkauan dan Sebaran (bright-pass + mipmap di GPU)
- Blur lensa: jumlah blur, bentuk bokeh (lingkaran, gelembung, 5 bilah, cincin), fokus di titik yang diketuk (dengan area fokus) atau subjek (AI), kilau bokeh untuk titik terang
- Detail: Tekstur, Ketajaman, Kurangi noise (luminans + detail), Noise warna. Filter tepi-sadar (edge-aware) di GPU, berjalan offline di perangkat
- Kurva tone: RGB dan per channel (merah, hijau, biru), titik bisa ditambah/digeser/dihapus
- Pencampur warna (HSL): hue, saturasi, luminans untuk 8 warna
- Color grading: roda warna untuk bayangan, midtone, highlight, dan global, plus pembauran dan keseimbangan
- Hapus objek/healing: sapu area, lalu diisi otomatis (PatchMatch multi-skala di Web Worker), tetap non-destruktif dan bisa diurungkan
- Masker (maks. 8 per foto) dengan penyesuaian lokal. Tiap masker berisi lapisan tanpa batas jumlah yang menambah atau mengurangi area; lapisan bisa disembunyikan, dibalik tambah/kurang, atau dihapus. Jenis lapisan: gradien linear, gradien radial, kuas (lukis/hapus), **Subjek** (AI menemukan objek utama apa pun secara otomatis: orang, pohon, bangunan, barang) dan **Objek** (ketuk benda di foto, AI memilihnya; bisa ditambah/dikurangi dengan ketukan). AI berjalan di perangkat, foto tidak dikirim ke mana pun: U²-Net-P (4,6 MB, `public/models`) mencari objek utama, lalu MediaPipe Interactive Segmenter (±30 MB, diunduh sekali) membuat tepi yang presisi
- Koreksi lensa dan perspektif: distorsi, aberasi kromatik (merah/sian, biru/kuning), vinyet lensa, perspektif vertikal/horizontal, putar, rasio aspek, skala
- Potong & putar: rasio (bebas, asli, 1:1, 4:5, 3:2, 16:9, 9:16), luruskan ±45°, putar 90°, balik
- Zoom preview: cubit (pinch) dua jari, scroll/Ctrl+scroll di desktop, ketuk dua kali untuk 250% ↔ pas layar; geser satu jari saat di-zoom
- Slider di HP hanya bergerak kalau bulatannya dipegang, jadi menggulir panel tidak mengubah nilai
- Tahan tombol bandingkan, atau tahan jari di foto, untuk melihat foto asli
- Tampilan: panel bergaya lembar dengan judul + tombol Reset per tab, titik penanda di tab yang sudah diedit, gelembung nilai saat menggeser slider, ketuk dua kali bulatan slider untuk reset, animasi halus
- Histogram langsung
- Preset bawaan + simpan preset sendiri
- Urungkan / ulangi (Ctrl/Cmd+Z, Shift untuk ulangi)
- Ekspor JPEG/PNG resolusi penuh, lewat lembar berbagi iPhone (Simpan Gambar → Foto)
- Bekerja offline setelah dibuka sekali

## Menjalankan

```bash
npm install
npm run dev      # server pengembangan
npm run build    # build produksi ke dist/
npm test         # unit test
```

## Memasang di iPhone

PWA butuh HTTPS. Deploy folder `dist/` ke hosting statis (mis. Vercel, Netlify, Cloudflare Pages),
buka alamatnya di Safari, lalu Bagikan → **Tambah ke Layar Utama**. Aplikasi akan terbuka layar penuh seperti app biasa,
dan data yang disimpan oleh app di layar utama tidak ikut dihapus otomatis oleh Safari.

## Struktur

- `src/engine/` – pipeline warna (shader WebGL), geometri crop/putar, riwayat undo, preset, ekspor
- `src/store/db.ts` – penyimpanan IndexedDB (foto asli, editan, thumbnail, preset)
- `src/ui/` – komponen React (perpustakaan, editor, slider, crop, ekspor)
- `public/sw.js`, `public/manifest.webmanifest` – dukungan PWA/offline
