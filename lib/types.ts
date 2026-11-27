export type LanguageOption = "auto" | "id" | "en";

export interface TranscriptSegment {
  id: number;
  start: number;
  end: number;
  text: string;
}

export interface TranscriptionResult {
  text: string;
  language: string;
  duration: number;
  segments: TranscriptSegment[];
  chunksCount: number;
}

export interface TranscribeApiResponse {
  text: string;
  language: string;
  duration: number;
  segments: TranscriptSegment[];
}

export type ProcessingStage =
  | "idle"
  | "decoding"
  | "extracting"
  | "chunking"
  | "transcribing"
  | "completed"
  | "error";

export interface ProcessingProgress {
  stage: ProcessingStage;
  message: string;
  currentChunk?: number;
  totalChunks?: number;
  percent: number;
}
