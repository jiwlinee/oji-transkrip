import type {
  TranscribeApiResponse,
  TranscriptSegment,
  TranscriptionResult,
} from "@/lib/types";

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const exponent = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1
  );
  const value = bytes / Math.pow(1024, exponent);
  return `${value.toFixed(exponent === 0 ? 0 : 2)} ${units[exponent]}`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "00:00";
  const totalSec = Math.round(seconds);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  if (hours > 0) {
    return `${String(hours).padStart(2, "0")}:${String(mins).padStart(
      2,
      "0"
    )}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatTimestampMMSS(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatSegmentRange(start: number, end: number): string {
  return `[${formatTimestampMMSS(start)} - ${formatTimestampMMSS(end)}]`;
}

export function formatSrtTimestamp(seconds: number): string {
  const safeMs = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(safeMs / 3_600_000);
  const mins = Math.floor((safeMs % 3_600_000) / 60_000);
  const secs = Math.floor((safeMs % 60_000) / 1000);
  const ms = safeMs % 1000;

  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(
    2,
    "0"
  )}:${String(secs).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

export function generateSrt(
  segments: TranscriptSegment[],
  fallbackText: string = "",
  fallbackDuration: number = 5
): string {
  const validSegments = segments.filter((s) => s.text.trim().length > 0);

  if (validSegments.length === 0) {
    const trimmed = fallbackText.trim();
    if (!trimmed) return "";
    const end = Math.max(1, fallbackDuration);
    return `1\n${formatSrtTimestamp(0)} --> ${formatSrtTimestamp(
      end
    )}\n${trimmed}\n`;
  }

  return (
    validSegments
      .map((seg, index) => {
        const start = Math.max(0, seg.start);
        const end = Math.max(start + 0.1, seg.end);
        return `${index + 1}\n${formatSrtTimestamp(
          start
        )} --> ${formatSrtTimestamp(end)}\n${seg.text.trim()}`;
      })
      .join("\n\n") + "\n"
  );
}

export function generatePlainText(
  segments: TranscriptSegment[],
  fullText: string,
  includeTimestamps: boolean
): string {
  const validSegments = segments.filter((s) => s.text.trim().length > 0);

  if (includeTimestamps && validSegments.length > 0) {
    return validSegments
      .map(
        (seg) =>
          `${formatSegmentRange(seg.start, seg.end)} ${seg.text.trim()}`
      )
      .join("\n");
  }

  if (fullText.trim().length > 0) {
    return fullText.trim();
  }

  return validSegments.map((seg) => seg.text.trim()).join(" ");
}

export interface ChunkTranscriptOutput {
  offsetSeconds: number;
  chunkDurationSeconds: number;
  response: TranscribeApiResponse;
}

export function mergeChunkResults(
  chunkOutputs: ChunkTranscriptOutput[]
): TranscriptionResult {
  const mergedSegments: TranscriptSegment[] = [];
  const textParts: string[] = [];
  let detectedLanguage = "unknown";
  let totalDuration = 0;

  for (const chunk of chunkOutputs) {
    const { offsetSeconds, chunkDurationSeconds, response } = chunk;

    if (
      detectedLanguage === "unknown" &&
      response.language &&
      response.language !== "unknown"
    ) {
      detectedLanguage = response.language;
    }

    const effectiveDuration =
      response.duration > 0 ? response.duration : chunkDurationSeconds;
    totalDuration += effectiveDuration;

    if (response.text.trim()) {
      textParts.push(response.text.trim());
    }

    if (response.segments.length > 0) {
      for (const seg of response.segments) {
        const text = seg.text.trim();
        if (!text) continue;

        const start = Math.max(0, seg.start + offsetSeconds);
        const end = Math.max(start, seg.end + offsetSeconds);

        mergedSegments.push({
          id: mergedSegments.length,
          start,
          end,
          text,
        });
      }
    } else if (response.text.trim()) {
      mergedSegments.push({
        id: mergedSegments.length,
        start: offsetSeconds,
        end: offsetSeconds + effectiveDuration,
        text: response.text.trim(),
      });
    }
  }

  return {
    text: textParts.join(" ").trim(),
    language: detectedLanguage,
    duration: totalDuration,
    segments: mergedSegments,
    chunksCount: chunkOutputs.length,
  };
}

export function getBaseFileName(fileName: string): string {
  const lastDot = fileName.lastIndexOf(".");
  const base = lastDot > 0 ? fileName.slice(0, lastDot) : fileName;
  return base.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "transkrip";
}

export function downloadTextFile(
  content: string,
  fileName: string,
  mimeType: string = "text/plain;charset=utf-8"
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
