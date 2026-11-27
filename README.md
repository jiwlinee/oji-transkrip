# Oji Transkrip

Aplikasi web modern untuk transkripsi file **audio** dan **video** menjadi teks serta subtitle `.srt` menggunakan **Next.js (App Router)**, **TypeScript**, **Tailwind CSS**, dan **Groq Whisper API (`whisper-large-v3-turbo`)**.

## Fitur Utama

- **Ekstraksi & Downsampling Audio di Browser**: Menggunakan Web Audio API (`AudioContext` & `OfflineAudioContext`) untuk mengekstrak trek audio dari file video/audio dan mengonversinya ke **16kHz Mono WAV** sebelum diunggah.
- **Auto-Chunking (< 4 MB per bagian)**: Rekaman berdurasi panjang dipecah otomatis di sisi browser menjadi potongan berdurasi pendek (< 3.8 MB per potongan) sehingga aman dari batas payload **4.5 MB** di Vercel Free Tier, lalu dikirim berurutan dan digabung kembali beserta offset timestamp-nya.
- **Dukungan Format Luas**:
  - Audio: `.mp3`, `.wav`, `.m4a`, `.ogg`, `.webm`
  - Video: `.mp4`, `.mkv`, `.mov`, `.webm`
- **Pilihan Bahasa**: Deteksi Otomatis (`auto`), Bahasa Indonesia (`id`), dan Bahasa Inggris (`en`).
- **Ekspor Fleksibel**: Toggle timestamp `[MM:SS - MM:SS]`, **Salin Teks**, **Download `.txt`**, dan **Download `.srt`**.

## Menjalankan di Lokal

1. **Instal dependensi:**
   ```bash
   npm install
   ```

2. **Konfigurasi Environment Variable:**
   Salin file `.env.example` menjadi `.env.local`:
   ```bash
   cp .env.example .env.local
   ```
   Lalu isi `GROQ_API_KEY` dengan API key dari [Groq Console](https://console.groq.com/keys):
   ```env
   GROQ_API_KEY=gsk_your_api_key_here
   ```

3. **Jalankan server pengembangan:**
   ```bash
   npm run dev
   ```
   Buka `http://localhost:3000` di browser.

4. **Uji build produksi:**
   ```bash
   npm run build
   ```

## Deploy ke Vercel (Free Tier)

1. Push repository proyek ini ke GitHub, GitLab, atau Bitbucket.
2. Buka [Vercel Dashboard](https://vercel.com/new) dan impor repository tersebut.
3. Pada bagian **Environment Variables**, tambahkan:
   - **Name**: `GROQ_API_KEY`
   - **Value**: API key Groq Anda (`gsk_...`)
4. Klik **Deploy**. Vercel akan otomatis mendeteksi Next.js App Router dan men-deploy aplikasi beserta serverless route `app/api/transcribe/route.ts`.
