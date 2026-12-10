# Deploy Breakout Speedball ke Vercel

Game ini sepenuhnya statis: satu file `dist/index.html`, sementara three.js dan font dimuat dari CDN. Vercel cukup menjalankan `npm run build` lalu menyajikan folder `dist/`. Semua pengaturannya sudah ada di `vercel.json`, jadi Anda tidak perlu mengubah apa pun di dashboard.

## 1. Deploy (5 menit)

**Lewat GitHub (disarankan):**

```bash
cd speedball
git init && git add . && git commit -m "Breakout Speedball"
git branch -M main
git remote add origin https://github.com/<akun-anda>/breakout-speedball.git
git push -u origin main
```

Buka vercel.com, pilih **Add New → Project**, lalu impor repo tersebut. Biarkan semua pengaturan default, karena Framework *Other*, build command, dan output directory sudah dibaca dari `vercel.json`. Klik **Deploy**.

**Atau lewat CLI:**

```bash
npm i -g vercel
cd speedball
vercel          # deploy preview
vercel --prod   # deploy production
```

Setelah selesai, Quick Match, Practice, Tournament, ketiga map, dan AI langsung bisa dimainkan di `https://<nama-project>.vercel.app`.

## 2. Multiplayer online di Vercel

**Tidak perlu diatur apa pun.** Vercel tidak bisa menjalankan server WebSocket yang terus hidup, jadi halaman game menghubungi *relay* publik terbuka sendiri. Begitu deploy selesai, pemain cukup:

1. Buka menu **MULTIPLAYER ROOM**.
2. Klik **Create a room** — pilih map, lalu kode room (5 karakter) dan **invite link** langsung muncul.
3. Klik **Copy invite link** dan kirim ke teman. Teman tinggal membuka link itu: dia langsung masuk ke lobby Anda tanpa mengetik kode atau memilih koneksi.
4. Keduanya pilih tim, teman klik **Ready up**, host klik **Start match**. Slot kosong diisi bot.

Yang terjadi di belakang layar:

- Game mencoba relay secara berurutan: relay milik situs ini (kalau diatur, lihat di bawah), lalu relay publik `broker.emqx.io`, `broker.hivemq.com`, `test.mosquitto.org`. Semuanya koneksi `wss://` keluar biasa, jadi tembus NAT dan sebagian besar jaringan kantor atau rumah tanpa port forwarding.
- Huruf pertama kode room menandai relay yang dipakai, jadi teman yang join lewat kode pasti terhubung ke relay yang sama.
- Setelah terhubung, tiap pasangan pemain di-*upgrade* ke **WebRTC langsung** (STUN + TURN terbuka untuk NAT ketat). Kalau kanal langsung gagal terbentuk, permainan tetap jalan lewat relay. Baris di bawah kode room menunjukkan jalur yang sedang dipakai.
- Kalau relay sempat terputus, game menyambung ulang sendiri dan lobby maupun match tidak bubar.

Batasnya: relay publik dipakai bersama orang lain di internet, jadi cocok untuk room kecil (sekitar 2–6 pemain manusia, sisanya bot) dan bukan untuk turnamen publik berisi banyak room sekaligus. Untuk itu, pakai relay sendiri di bawah.

### Opsional — jalankan room lewat infrastruktur sendiri

Kalau diisi, pilihan ini otomatis dipakai lebih dulu daripada relay publik. Pemain tidak perlu mengubah apa pun di menu.

**Supabase Realtime (tanpa server):**

1. Buat project gratis di supabase.com.
2. Buka **Project Settings → API**, salin **Project URL** dan **anon public key**. Key ini memang dirancang untuk dipakai di browser.
3. Anda tidak perlu membuat tabel apa pun — game hanya memakai *broadcast channel*.
4. Di Vercel: **Project → Settings → Environment Variables**, tambahkan `SUPABASE_URL` dan `SUPABASE_ANON_KEY`.
5. **Redeploy**. Variabel ini disuntikkan saat build, jadi tanpa redeploy tidak berlaku.

**Relay WebSocket sendiri (Render / Railway / Fly / VPS):**

`server/server.js` adalah relay ringan. Contoh di Render:

1. **New → Web Service**, pilih repo yang sama.
2. Build command `npm install`, start command `npm start`.
3. Tambahkan env `ALLOWED_ORIGINS=https://<nama-project>.vercel.app` (opsional, membatasi siapa yang boleh terhubung).
4. Salin URL-nya, misalnya `https://breakout-relay.onrender.com`.
5. Di Vercel tambahkan `BK_WS_URL=wss://breakout-relay.onrender.com`, lalu redeploy.

Gunakan **`wss://`**, bukan `ws://` — situs Vercel memakai HTTPS dan browser memblokir `ws://`. Game akan memberi peringatan kalau salah. Perlu diingat, layanan gratis Render/Railway sering tertidur, jadi koneksi pertama bisa lambat atau gagal sekali.

### Variabel opsional lain

- `BK_DEFAULT_TRANSPORT` — mengunci pilihan koneksi di menu: `auto` (bawaan), `ws`, `supabase`, `rtc-ws`, `rtc-supabase`, `local`, atau `rtc-local`.

Lihat `.env.example` untuk contoh lengkap.

## 3. Checklist sebelum go-live

- [ ] `npm run build` di laptop berhasil dan mencetak `wrote dist/index.html …`
- [ ] Buka URL Vercel di desktop: menu muncul, Quick Match jalan, klik layar untuk mengunci mouse
- [ ] Tekan **F** untuk FPS counter; Settings → Graphics: **Auto** (default)
- [ ] Coba di HP: kontrol sentuh muncul saat match
- [ ] Multiplayer: buat room di satu perangkat, buka invite link di perangkat lain, lalu mulai match
- [ ] (Opsional) Tambah domain sendiri di **Vercel → Settings → Domains**

## Catatan teknis

- `vercel.json` menangani build (`npm run build`), output (`dist`), header keamanan, dan `Cache-Control: must-revalidate` untuk halaman utama, sehingga update langsung terlihat setelah deploy.
- `.vercelignore` mengecualikan `server/`, `test/`, dan `node_modules` dari upload Vercel.
- Tidak ada API key rahasia di kode. *Anon key* Supabase memang publik.
- Konfigurasi ini sudah diuji dengan `vercel build` (Vercel CLI resmi), dan hasil build-nya dijalankan di browser tanpa error.
- Jalur online diuji ujung ke ujung memakai relay MQTT lokal: buat room, join lewat invite link, lobby, ready, mulai match, gerakan pemain tersinkron dua arah, kanal WebRTC terbentuk, dan pemulihan otomatis setelah relay dimatikan lalu dinyalakan lagi. Alamat relay publik di atas tidak bisa dijangkau dari lingkungan pengujian, jadi itu yang perlu Anda coba sekali setelah deploy.
