import TranscriptionStudio from "@/components/TranscriptionStudio";

export default function HomePage() {
  return (
    <main className="flex-1 flex flex-col justify-between">
      <TranscriptionStudio />
      <footer className="py-6 text-center text-xs text-slate-400 px-4">
        <p>
          Pemrosesan & ekstraksi audio berjalan lokal di browser Anda (16kHz
          mono WAV) sebelum dikirim ke Groq Whisper API.
        </p>
      </footer>
    </main>
  );
}
