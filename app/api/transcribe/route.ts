import { NextRequest, NextResponse } from "next/server";
import type { TranscribeApiResponse, TranscriptSegment } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const GROQ_TRANSCRIPTION_URL =
  "https://api.groq.com/openai/v1/audio/transcriptions";
const WHISPER_MODEL = "whisper-large-v3-turbo";
const MAX_VERCEL_SAFE_BYTES = 4.5 * 1024 * 1024; // 4.5 MB Vercel serverless limit

interface GroqVerboseSegment {
  id?: number;
  start?: number;
  end?: number;
  text?: string;
}

interface GroqVerboseResponse {
  text?: string;
  language?: string;
  duration?: number;
  segments?: GroqVerboseSegment[];
}

interface GroqErrorPayload {
  error?: {
    message?: string;
    type?: string;
    code?: string;
  };
}

export async function POST(req: NextRequest) {
  const apiKey = process.env.GROQ_API_KEY?.trim();

  if (!apiKey || apiKey === "gsk_your_api_key_here") {
    return NextResponse.json(
      {
        error:
          "GROQ_API_KEY belum diatur di server. Tambahkan GROQ_API_KEY di file .env.local (lokal) atau Environment Variables di Vercel.",
        code: "MISSING_API_KEY",
      },
      { status: 500 }
    );
  }

  let incomingFormData: FormData;
  try {
    incomingFormData = await req.formData();
  } catch {
    return NextResponse.json(
      {
        error:
          "Gagal membaca data upload. Pastikan permintaan menggunakan multipart/form-data yang valid.",
        code: "INVALID_FORM_DATA",
      },
      { status: 400 }
    );
  }

  const fileEntry = incomingFormData.get("file");
  const languageEntry = incomingFormData.get("language");
  const promptEntry = incomingFormData.get("prompt");

  if (!(fileEntry instanceof Blob) || fileEntry.size === 0) {
    return NextResponse.json(
      {
        error: "File audio tidak ditemukan atau kosong.",
        code: "MISSING_FILE",
      },
      { status: 400 }
    );
  }

  if (fileEntry.size > MAX_VERCEL_SAFE_BYTES) {
    return NextResponse.json(
      {
        error:
          "Ukuran potongan audio melebihi batas 4.5 MB Vercel Serverless Function. Silakan gunakan pemrosesan audio di sisi browser.",
        code: "PAYLOAD_TOO_LARGE",
      },
      { status: 413 }
    );
  }

  const fileName =
    fileEntry instanceof File && fileEntry.name ? fileEntry.name : "audio.wav";

  const groqFormData = new FormData();
  groqFormData.append("file", fileEntry, fileName);
  groqFormData.append("model", WHISPER_MODEL);
  groqFormData.append("response_format", "verbose_json");
  groqFormData.append("temperature", "0");

  if (typeof languageEntry === "string") {
    const normalizedLang = languageEntry.trim().toLowerCase();
    if (normalizedLang && normalizedLang !== "auto") {
      groqFormData.append("language", normalizedLang);
    }
  }

  if (typeof promptEntry === "string" && promptEntry.trim().length > 0) {
    groqFormData.append("prompt", promptEntry.trim().slice(-220));
  }

  let groqResponse: Response;
  try {
    groqResponse = await fetch(GROQ_TRANSCRIPTION_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: groqFormData,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Koneksi ke Groq API gagal.";
    return NextResponse.json(
      {
        error: `Tidak dapat terhubung ke layanan Groq API: ${message}`,
        code: "GROQ_NETWORK_ERROR",
      },
      { status: 502 }
    );
  }

  if (!groqResponse.ok) {
    let detail = "";
    let groqCode = "";

    try {
      const errorData = (await groqResponse.json()) as GroqErrorPayload;
      detail = errorData.error?.message || "";
      groqCode = errorData.error?.code || "";
    } catch {
      detail = await groqResponse.text().catch(() => "");
    }

    if (groqResponse.status === 401 || groqResponse.status === 403) {
      return NextResponse.json(
        {
          error:
            "GROQ_API_KEY tidak valid atau tidak memiliki izin. Periksa kembali API key Anda di Groq Console.",
          code: "INVALID_API_KEY",
          detail,
        },
        { status: 401 }
      );
    }

    if (groqResponse.status === 429) {
      const retryAfter = groqResponse.headers.get("retry-after");
      const retryHint = retryAfter
        ? ` Silakan coba lagi dalam ${retryAfter} detik.`
        : " Silakan tunggu beberapa saat lalu coba lagi.";
      return NextResponse.json(
        {
          error: `Kuota atau batas kecepatan (rate limit) Groq API tercapai.${retryHint}`,
          code: "RATE_LIMIT_EXCEEDED",
          detail,
        },
        { status: 429 }
      );
    }

    if (groqResponse.status === 413) {
      return NextResponse.json(
        {
          error:
            "Ukuran audio ditolak karena terlalu besar oleh Groq API.",
          code: "GROQ_PAYLOAD_TOO_LARGE",
          detail,
        },
        { status: 413 }
      );
    }

    return NextResponse.json(
      {
        error: detail
          ? `Groq API mengembalikan kesalahan (${groqResponse.status}): ${detail}`
          : `Groq API mengembalikan kesalahan HTTP ${groqResponse.status}.`,
        code: groqCode || "GROQ_API_ERROR",
      },
      { status: groqResponse.status >= 500 ? 502 : groqResponse.status }
    );
  }

  let groqData: GroqVerboseResponse;
  try {
    groqData = (await groqResponse.json()) as GroqVerboseResponse;
  } catch {
    return NextResponse.json(
      {
        error: "Respons dari Groq API tidak valid (bukan JSON).",
        code: "INVALID_GROQ_RESPONSE",
      },
      { status: 502 }
    );
  }

  const rawSegments = Array.isArray(groqData.segments)
    ? groqData.segments
    : [];

  const segments: TranscriptSegment[] = rawSegments
    .map((seg, index) => ({
      id: typeof seg.id === "number" ? seg.id : index,
      start: typeof seg.start === "number" ? seg.start : 0,
      end: typeof seg.end === "number" ? seg.end : 0,
      text: typeof seg.text === "string" ? seg.text.trim() : "",
    }))
    .filter((seg) => seg.text.length > 0);

  const normalizedText =
    typeof groqData.text === "string" ? groqData.text.trim() : "";

  const payload: TranscribeApiResponse = {
    text: normalizedText,
    language:
      typeof groqData.language === "string" ? groqData.language : "unknown",
    duration: typeof groqData.duration === "number" ? groqData.duration : 0,
    segments,
  };

  return NextResponse.json(payload);
}
