const AUDIO_EXTENSIONS = new Set(["mp3", "wav", "m4a", "ogg", "webm"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "mkv", "mov", "webm"]);
// Format yang didukung langsung oleh endpoint Groq Whisper API
const GROQ_DIRECT_EXTENSIONS = new Set([
  "mp3",
  "mp4",
  "m4a",
  "ogg",
  "wav",
  "webm",
  "mpeg",
  "mpga",
  "flac",
]);

export const ACCEPTED_MEDIA_EXTENSIONS = [
  ".mp3",
  ".wav",
  ".m4a",
  ".ogg",
  ".webm",
  ".mp4",
  ".mkv",
  ".mov",
];

// Batas aman pengiriman file asli langsung ke Vercel Serverless Function (batas 4.5 MB)
export const DIRECT_UPLOAD_MAX_BYTES = 4 * 1024 * 1024; // 4 MB

export const TARGET_SAMPLE_RATE = 16000;
// Batas payload Vercel Serverless Function adalah 4.5 MB.
// Gunakan batas maksimal 3.8 MB per potongan WAV agar selalu aman di bawah 4 MB
// bahkan setelah ditambah header multipart/form-data.
export const MAX_CHUNK_WAV_BYTES = 3_800_000;
const WAV_HEADER_BYTES = 44;
const BYTES_PER_SAMPLE = 2; // 16-bit PCM mono
const MAX_SAMPLES_PER_CHUNK = Math.floor(
  (MAX_CHUNK_WAV_BYTES - WAV_HEADER_BYTES) / BYTES_PER_SAMPLE
);

export interface AudioChunk {
  index: number;
  blob: Blob;
  fileName: string;
  startOffsetSeconds: number;
  durationSeconds: number;
  sizeBytes: number;
}

export interface ExtractedAudioResult {
  chunks: AudioChunk[];
  totalDuration: number;
  totalWavBytes: number;
  mode: "direct" | "extracted" | "direct-fallback";
}

export interface MediaFileValidation {
  valid: boolean;
  kind: "audio" | "video" | null;
  extension: string;
  error?: string;
}

export function validateMediaFile(file: File): MediaFileValidation {
  const nameParts = file.name.toLowerCase().split(".");
  const extension = nameParts.length > 1 ? nameParts.pop() || "" : "";
  const mime = (file.type || "").toLowerCase();

  const isAudioExt = AUDIO_EXTENSIONS.has(extension);
  const isVideoExt = VIDEO_EXTENSIONS.has(extension);

  if (isVideoExt && extension !== "webm") {
    return { valid: true, kind: "video", extension };
  }

  if (extension === "webm") {
    const kind = mime.startsWith("audio/") ? "audio" : "video";
    return { valid: true, kind, extension };
  }

  if (isAudioExt) {
    return { valid: true, kind: "audio", extension };
  }

  if (mime.startsWith("audio/")) {
    return { valid: true, kind: "audio", extension: extension || "audio" };
  }

  if (mime.startsWith("video/")) {
    return { valid: true, kind: "video", extension: extension || "video" };
  }

  return {
    valid: false,
    kind: null,
    extension,
    error: `Format file "${file.name}" tidak didukung. Gunakan file audio (.mp3, .wav, .m4a, .ogg, .webm) atau video (.mp4, .mkv, .mov, .webm).`,
  };
}

function writeAsciiString(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

export function encodeWav16BitMono(
  samples: Float32Array,
  sampleRate: number = TARGET_SAMPLE_RATE
): Blob {
  const dataByteLength = samples.length * BYTES_PER_SAMPLE;
  const buffer = new ArrayBuffer(WAV_HEADER_BYTES + dataByteLength);
  const view = new DataView(buffer);

  // RIFF chunk descriptor
  writeAsciiString(view, 0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeAsciiString(view, 8, "WAVE");

  // fmt sub-chunk
  writeAsciiString(view, 12, "fmt ");
  view.setUint32(16, 16, true); // PCM header size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, 1, true); // NumChannels = 1 (Mono)
  view.setUint32(24, sampleRate, true); // SampleRate
  view.setUint32(28, sampleRate * BYTES_PER_SAMPLE, true); // ByteRate
  view.setUint16(32, BYTES_PER_SAMPLE, true); // BlockAlign
  view.setUint16(34, 16, true); // BitsPerSample

  // data sub-chunk
  writeAsciiString(view, 36, "data");
  view.setUint32(40, dataByteLength, true);

  let offset = WAV_HEADER_BYTES;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    view.setInt16(offset, int16, true);
    offset += BYTES_PER_SAMPLE;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

function getFileExtension(fileName: string): string {
  const parts = fileName.toLowerCase().split(".");
  return parts.length > 1 ? parts.pop() || "" : "";
}

function isGroqDirectFormat(file: File): boolean {
  const ext = getFileExtension(file.name);
  if (GROQ_DIRECT_EXTENSIONS.has(ext)) {
    return true;
  }
  const mime = (file.type || "").toLowerCase();
  return (
    mime.startsWith("audio/mpeg") ||
    mime.startsWith("audio/mp3") ||
    mime.startsWith("audio/mp4") ||
    mime.startsWith("video/mp4") ||
    mime.startsWith("audio/m4a") ||
    mime.startsWith("audio/x-m4a") ||
    mime.startsWith("audio/ogg") ||
    mime.startsWith("application/ogg") ||
    mime.startsWith("audio/wav") ||
    mime.startsWith("audio/wave") ||
    mime.startsWith("audio/x-wav") ||
    mime.startsWith("audio/webm") ||
    mime.startsWith("video/webm")
  );
}

function createDirectUploadResult(
  file: File,
  mode: "direct" | "direct-fallback"
): ExtractedAudioResult {
  return {
    chunks: [
      {
        index: 0,
        blob: file,
        fileName: file.name || "audio",
        startOffsetSeconds: 0,
        durationSeconds: 0,
        sizeBytes: file.size,
      },
    ],
    totalDuration: 0,
    totalWavBytes: file.size,
    mode,
  };
}

export type AudioExtractionStageCallback = (info: {
  stage: "decoding" | "extracting" | "chunking";
  message: string;
  percent: number;
}) => void;

export async function extractAndChunkAudio(
  file: File,
  onProgress?: AudioExtractionStageCallback
): Promise<ExtractedAudioResult> {
  // 1. Jika ukuran file asli <= 4 MB dan format didukung langsung oleh Groq API,
  // langsung kirim file aslinya tanpa melewati Web Audio API (decodeAudioData).
  if (file.size <= DIRECT_UPLOAD_MAX_BYTES && isGroqDirectFormat(file)) {
    return createDirectUploadResult(file, "direct");
  }

  // 2. Jalankan ekstraksi & chunking 16kHz mono WAV di browser jika ukuran file > 4 MB
  // (atau format kontainer non-standar seperti .mkv/.mov yang perlu dikonversi).
  try {
    if (typeof window === "undefined") {
      throw new Error("Pemrosesan audio hanya dapat dijalankan di browser.");
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;

    if (!AudioCtx || typeof window.OfflineAudioContext === "undefined") {
      throw new Error(
        "Browser Anda tidak mendukung Web Audio API (AudioContext / OfflineAudioContext)."
      );
    }

    onProgress?.({
      stage: "decoding",
      message: "Membaca dan mendekode trek audio dari file...",
      percent: 10,
    });

    let arrayBuffer: ArrayBuffer;
    try {
      arrayBuffer = await file.arrayBuffer();
    } catch {
      throw new Error(
        "Gagal membaca file dari perangkat. Pastikan file tidak rusak atau terkunci."
      );
    }

    const audioCtx = new AudioCtx();
    let decodedBuffer: AudioBuffer;
    try {
      decodedBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    } catch {
      throw new Error(
        `Browser tidak dapat mendekode audio dari "${file.name}". Pastikan file berisi trek audio yang valid (untuk video .mkv/.mov dengan codec tertentu seperti AC-3/DTS, coba konversi terlebih dahulu ke .mp4 atau .mp3).`
      );
    } finally {
      await audioCtx.close().catch(() => {});
    }

    if (
      !decodedBuffer ||
      decodedBuffer.duration <= 0 ||
      decodedBuffer.length === 0
    ) {
      throw new Error("File tidak memiliki durasi audio yang valid.");
    }

    onProgress?.({
      stage: "extracting",
      message: "Mengekstrak audio & downsampling ke 16kHz mono...",
      percent: 25,
    });

    const targetLength = Math.max(
      1,
      Math.ceil(decodedBuffer.duration * TARGET_SAMPLE_RATE)
    );
    const offlineCtx = new OfflineAudioContext(
      1,
      targetLength,
      TARGET_SAMPLE_RATE
    );

    const source = offlineCtx.createBufferSource();
    source.buffer = decodedBuffer;
    source.connect(offlineCtx.destination);
    source.start(0);

    let renderedBuffer: AudioBuffer;
    try {
      renderedBuffer = await offlineCtx.startRendering();
    } catch {
      throw new Error(
        "Gagal melakukan rendering ulang audio ke 16kHz mono. File mungkin terlalu panjang untuk memori browser."
      );
    }

    const monoSamples = renderedBuffer.getChannelData(0);
    const totalSamples = monoSamples.length;
    const totalWavBytes = WAV_HEADER_BYTES + totalSamples * BYTES_PER_SAMPLE;
    const chunkCount = Math.max(
      1,
      Math.ceil(totalSamples / MAX_SAMPLES_PER_CHUNK)
    );

    if (chunkCount > 1) {
      onProgress?.({
        stage: "chunking",
        message: `Ukuran audio melebihi batas 4 MB, memecah otomatis menjadi ${chunkCount} bagian...`,
        percent: 35,
      });
    }

    const samplesPerChunk = Math.ceil(totalSamples / chunkCount);
    const chunks: AudioChunk[] = [];

    for (let i = 0; i < chunkCount; i++) {
      const startSample = i * samplesPerChunk;
      const endSample = Math.min(totalSamples, (i + 1) * samplesPerChunk);
      if (startSample >= endSample) continue;

      const slice = monoSamples.subarray(startSample, endSample);
      const wavBlob = encodeWav16BitMono(slice, TARGET_SAMPLE_RATE);

      chunks.push({
        index: chunks.length,
        blob: wavBlob,
        fileName: `audio-part-${chunks.length + 1}.wav`,
        startOffsetSeconds: startSample / TARGET_SAMPLE_RATE,
        durationSeconds: slice.length / TARGET_SAMPLE_RATE,
        sizeBytes: wavBlob.size,
      });
    }

    return {
      chunks,
      totalDuration: decodedBuffer.duration,
      totalWavBytes,
      mode: "extracted",
    };
  } catch (err) {
    // 3. Fallback: jika ekstraksi browser gagal pada file <= 4 MB,
    // kirim file aslinya langsung ke server.
    if (file.size <= DIRECT_UPLOAD_MAX_BYTES) {
      return createDirectUploadResult(file, "direct-fallback");
    }
    throw err;
  }
}
