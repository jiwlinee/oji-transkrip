"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  Download,
  FileAudio,
  FileText,
  FileVideo,
  Globe,
  Loader2,
  Sparkles,
  Subtitles,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import {
  ACCEPTED_MEDIA_EXTENSIONS,
  extractAndChunkAudio,
  validateMediaFile,
} from "@/lib/audio-processor";
import {
  downloadTextFile,
  formatBytes,
  formatDuration,
  formatSegmentRange,
  generatePlainText,
  generateSrt,
  getBaseFileName,
  mergeChunkResults,
  type ChunkTranscriptOutput,
} from "@/lib/transcript-utils";
import type {
  LanguageOption,
  ProcessingProgress,
  TranscribeApiResponse,
  TranscriptionResult,
} from "@/lib/types";

const LANGUAGE_OPTIONS: Array<{ value: LanguageOption; label: string }> = [
  { value: "auto", label: "Deteksi Otomatis" },
  { value: "id", label: "Bahasa Indonesia (id)" },
  { value: "en", label: "Bahasa Inggris (en)" },
];

const INITIAL_PROGRESS: ProcessingProgress = {
  stage: "idle",
  message: "",
  percent: 0,
};

export default function TranscriptionStudio() {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [mediaKind, setMediaKind] = useState<"audio" | "video" | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [language, setLanguage] = useState<LanguageOption>("auto");
  const [showTimestamps, setShowTimestamps] = useState(true);

  const [progress, setProgress] =
    useState<ProcessingProgress>(INITIAL_PROGRESS);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<TranscriptionResult | null>(null);
  const [copied, setCopied] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const isProcessing =
    progress.stage === "decoding" ||
    progress.stage === "extracting" ||
    progress.stage === "chunking" ||
    progress.stage === "transcribing";

  // Clean up object URL when file changes or unmounts
  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(selectedFile);
    setPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [selectedFile]);

  const handleSelectFile = useCallback((file: File | null | undefined) => {
    if (!file) return;
    setErrorMessage(null);

    const validation = validateMediaFile(file);
    if (!validation.valid) {
      setErrorMessage(validation.error || "Format file tidak didukung.");
      return;
    }

    setSelectedFile(file);
    setMediaKind(validation.kind);
    setResult(null);
    setProgress(INITIAL_PROGRESS);
  }, []);

  const handleClearFile = useCallback(() => {
    if (isProcessing) return;
    setSelectedFile(null);
    setMediaKind(null);
    setResult(null);
    setErrorMessage(null);
    setProgress(INITIAL_PROGRESS);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, [isProcessing]);

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isProcessing) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (isProcessing) return;

    const droppedFile = e.dataTransfer.files?.[0];
    handleSelectFile(droppedFile);
  };

  const handleCancel = () => {
    abortControllerRef.current?.abort();
  };

  const handleTranscribe = async () => {
    if (!selectedFile || isProcessing) return;

    setErrorMessage(null);
    setResult(null);
    setCopied(false);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const extracted = await extractAndChunkAudio(selectedFile, (info) => {
        setProgress({
          stage: info.stage,
          message: info.message,
          percent: info.percent,
        });
      });

      if (controller.signal.aborted) {
        throw new DOMException("Dibatalkan oleh pengguna", "AbortError");
      }

      const totalChunks = extracted.chunks.length;
      const chunkOutputs: ChunkTranscriptOutput[] = [];
      let previousPrompt = "";

      for (let i = 0; i < totalChunks; i++) {
        if (controller.signal.aborted) {
          throw new DOMException("Dibatalkan oleh pengguna", "AbortError");
        }

        const chunk = extracted.chunks[i];
        const stepPercent =
          extracted.mode === "extracted"
            ? Math.round(40 + ((i + 0.5) / totalChunks) * 55)
            : 55;

        const chunkMessage =
          totalChunks > 1
            ? `Memproses bagian ${i + 1}/${totalChunks} (${formatBytes(
                chunk.sizeBytes
              )})...`
            : extracted.mode === "direct"
            ? `Mengirim file langsung ke Groq Whisper (${formatBytes(
                chunk.sizeBytes
              )})...`
            : extracted.mode === "direct-fallback"
            ? `Ekstraksi browser dilewati, mengirim file asli ke Groq Whisper (${formatBytes(
                chunk.sizeBytes
              )})...`
            : `Mengirim audio ke Groq Whisper (${formatBytes(
                chunk.sizeBytes
              )})...`;

        setProgress({
          stage: "transcribing",
          message: chunkMessage,
          currentChunk: i + 1,
          totalChunks,
          percent: stepPercent,
        });

        const formData = new FormData();
        formData.append("file", chunk.blob, chunk.fileName);
        formData.append("language", language);
        if (previousPrompt) {
          formData.append("prompt", previousPrompt);
        }

        const response = await fetch("/api/transcribe", {
          method: "POST",
          body: formData,
          signal: controller.signal,
        });

        const data = (await response.json().catch(() => ({}))) as
          | TranscribeApiResponse
          | { error?: string };

        if (!response.ok) {
          const msg =
            "error" in data && data.error
              ? data.error
              : `Gagal memproses bagian ${i + 1}/${totalChunks} (HTTP ${
                  response.status
                }).`;
          throw new Error(msg);
        }

        const apiResult = data as TranscribeApiResponse;
        chunkOutputs.push({
          offsetSeconds: chunk.startOffsetSeconds,
          chunkDurationSeconds: chunk.durationSeconds,
          response: apiResult,
        });

        if (apiResult.text) {
          previousPrompt = apiResult.text.slice(-200);
        }
      }

      const merged = mergeChunkResults(chunkOutputs);
      if (merged.duration <= 0 && extracted.totalDuration > 0) {
        merged.duration = extracted.totalDuration;
      }

      setResult(merged);
      setProgress({
        stage: "completed",
        message: "Selesai",
        currentChunk: totalChunks,
        totalChunks,
        percent: 100,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setProgress(INITIAL_PROGRESS);
        setErrorMessage("Proses transkripsi dibatalkan.");
      } else {
        const message =
          err instanceof Error
            ? err.message
            : "Terjadi kesalahan yang tidak terduga saat transkripsi.";
        setProgress({
          stage: "error",
          message: "Gagal",
          percent: 0,
        });
        setErrorMessage(message);
      }
    } finally {
      abortControllerRef.current = null;
    }
  };

  const formattedPlainText = useMemo(() => {
    if (!result) return "";
    return generatePlainText(result.segments, result.text, showTimestamps);
  }, [result, showTimestamps]);

  const handleCopyText = async () => {
    if (!formattedPlainText) return;
    try {
      await navigator.clipboard.writeText(formattedPlainText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      setErrorMessage(
        "Gagal menyalin ke clipboard. Silakan salin teks secara manual."
      );
    }
  };

  const handleDownloadTxt = () => {
    if (!formattedPlainText || !selectedFile) return;
    const base = getBaseFileName(selectedFile.name);
    downloadTextFile(
      formattedPlainText,
      `${base}-transkrip.txt`,
      "text/plain;charset=utf-8"
    );
  };

  const handleDownloadSrt = () => {
    if (!result || !selectedFile) return;
    const srtContent = generateSrt(
      result.segments,
      result.text,
      result.duration
    );
    if (!srtContent) return;
    const base = getBaseFileName(selectedFile.name);
    downloadTextFile(
      srtContent,
      `${base}-subtitle.srt`,
      "application/x-subrip;charset=utf-8"
    );
  };

  return (
    <div className="w-full max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-6">
      {/* Header */}
      <header className="text-center space-y-3">
        <div className="inline-flex items-center gap-2 rounded-full bg-indigo-50 border border-indigo-100 px-3.5 py-1 text-xs font-medium text-indigo-700">
          <Sparkles className="w-3.5 h-3.5" />
          <span>Groq Whisper Large V3 Turbo · Client-Side Audio Engine</span>
        </div>
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900">
          Oji Transkrip
        </h1>
        <p className="text-sm sm:text-base text-slate-600 max-w-2xl mx-auto leading-relaxed">
          Ubah rekaman audio maupun video menjadi teks akurat dan subtitle{" "}
          <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded text-slate-800">
            .srt
          </code>{" "}
          secara cepat. File &le; 4 MB dikirim langsung ke Groq API, sedangkan
          file &gt; 4 MB diekstrak ke 16kHz mono WAV dan dipecah otomatis agar
          aman untuk batas 4.5 MB Vercel Free Tier.
        </p>
      </header>

      {/* Main Card */}
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 sm:p-7 space-y-6">
        {/* Upload / Dropzone */}
        {!selectedFile ? (
          <div
            role="button"
            tabIndex={0}
            aria-label="Area unggah file audio atau video"
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`group relative rounded-xl border-2 border-dashed p-8 sm:p-10 text-center cursor-pointer transition-all duration-200 ${
              isDragging
                ? "border-indigo-500 bg-indigo-50/70 scale-[1.01]"
                : "border-slate-200 hover:border-indigo-300 hover:bg-slate-50/70"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept={`${ACCEPTED_MEDIA_EXTENSIONS.join(",")},audio/*,video/*`}
              onChange={(e) => handleSelectFile(e.target.files?.[0])}
              className="hidden"
            />
            <div className="mx-auto w-12 h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center mb-4 group-hover:scale-105 transition-transform">
              <UploadCloud className="w-6 h-6" />
            </div>
            <p className="text-base font-semibold text-slate-800">
              Seret & lepas file audio atau video di sini
            </p>
            <p className="text-sm text-slate-500 mt-1">
              atau{" "}
              <span className="text-indigo-600 font-medium underline underline-offset-2">
                pilih file dari perangkat
              </span>
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5 text-xs text-slate-500">
              <span className="px-2 py-0.5 rounded-md bg-slate-100 font-mono">
                Audio: .mp3 .wav .m4a .ogg .webm
              </span>
              <span className="px-2 py-0.5 rounded-md bg-slate-100 font-mono">
                Video: .mp4 .mkv .mov .webm
              </span>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                  {mediaKind === "video" ? (
                    <FileVideo className="w-5 h-5" />
                  ) : (
                    <FileAudio className="w-5 h-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 truncate">
                    {selectedFile.name}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-slate-500">
                    <span className="inline-flex items-center px-2 py-0.5 rounded bg-white border border-slate-200 font-medium text-slate-700 uppercase">
                      {mediaKind === "video" ? "Video" : "Audio"}
                    </span>
                    <span className="font-mono">
                      {formatBytes(selectedFile.size)}
                    </span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleClearFile}
                disabled={isProcessing}
                title="Hapus file"
                className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-40 disabled:pointer-events-none transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>

            {/* Compact Media Preview */}
            {previewUrl && (
              <div className="pt-1">
                {mediaKind === "video" ? (
                  <video
                    src={previewUrl}
                    controls
                    className="w-full max-h-56 rounded-lg bg-black/95 border border-slate-200"
                  />
                ) : (
                  <audio src={previewUrl} controls className="w-full h-10" />
                )}
              </div>
            )}
          </div>
        )}

        {/* Controls Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
          <div className="space-y-1.5">
            <label
              htmlFor="language-select"
              className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500"
            >
              <Globe className="w-3.5 h-3.5" />
              Bahasa Audio
            </label>
            <select
              id="language-select"
              value={language}
              disabled={isProcessing}
              onChange={(e) => setLanguage(e.target.value as LanguageOption)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-4 h-[42px]">
            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                checked={showTimestamps}
                onChange={(e) => setShowTimestamps(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-slate-400" />
                Tampilkan Timestamp
              </span>
            </label>
          </div>
        </div>

        {/* Action Button */}
        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={handleTranscribe}
            disabled={!selectedFile || isProcessing}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {isProcessing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Sedang Memproses...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>Mulai Transkrip</span>
              </>
            )}
          </button>

          {isProcessing && (
            <button
              type="button"
              onClick={handleCancel}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <X className="w-4 h-4" />
              <span>Batalkan</span>
            </button>
          )}
        </div>

        {/* Progress Indicator */}
        {progress.stage !== "idle" && progress.stage !== "error" && (
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4 space-y-2.5">
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2 font-medium text-indigo-950">
                {progress.stage === "completed" ? (
                  <Check className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Loader2 className="w-4 h-4 text-indigo-600 animate-spin" />
                )}
                <span>{progress.message}</span>
              </div>
              <span className="font-mono text-xs font-semibold text-indigo-700">
                {progress.percent}%
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-indigo-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  progress.stage === "completed"
                    ? "bg-emerald-500"
                    : "bg-indigo-600"
                }`}
                style={{ width: `${progress.percent}%` }}
              />
            </div>
          </div>
        )}

        {/* Error Alert */}
        {errorMessage && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 p-4 flex items-start gap-3 text-sm text-rose-800"
          >
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="flex-1 space-y-1">
              <p className="font-semibold text-rose-900">
                Terjadi Kesalahan
              </p>
              <p className="leading-relaxed">{errorMessage}</p>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              aria-label="Tutup pesan kesalahan"
              className="text-rose-400 hover:text-rose-600 p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </section>

      {/* Transcript Output Panel */}
      {result && (
        <section className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 sm:p-7 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-slate-900">
                Hasil Transkrip
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="px-2 py-0.5 rounded-md bg-slate-100 font-medium text-slate-700">
                  Durasi: {formatDuration(result.duration)}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-slate-100 font-medium text-slate-700 capitalize">
                  Bahasa: {result.language}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-slate-100 font-medium text-slate-700">
                  {result.segments.length} segmen
                </span>
                {result.chunksCount > 1 && (
                  <span className="px-2 py-0.5 rounded-md bg-indigo-50 font-medium text-indigo-700">
                    Digabung dari {result.chunksCount} bagian
                  </span>
                )}
              </div>
            </div>

            {/* Export Actions */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyText}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-600" />
                    <span className="text-emerald-700">Tersalin!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-slate-500" />
                    <span>Salin Teks</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleDownloadTxt}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <FileText className="w-4 h-4 text-slate-500" />
                <span>Download .txt</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadSrt}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-slate-800 transition-colors"
              >
                <Subtitles className="w-4 h-4" />
                <span>Download .srt</span>
                <Download className="w-3.5 h-3.5 opacity-75" />
              </button>
            </div>
          </div>

          {/* Transcript Content */}
          <div className="transcript-scroll max-h-[480px] overflow-y-auto pr-1">
            {showTimestamps && result.segments.length > 0 ? (
              <div className="space-y-2.5">
                {result.segments.map((segment) => (
                  <div
                    key={segment.id}
                    className="flex flex-col sm:flex-row sm:items-baseline gap-1.5 sm:gap-3 rounded-lg p-2.5 hover:bg-slate-50 transition-colors"
                  >
                    <span className="font-mono text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded-md shrink-0 w-fit">
                      {formatSegmentRange(segment.start, segment.end)}
                    </span>
                    <p className="text-sm sm:text-[15px] text-slate-800 leading-relaxed">
                      {segment.text}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50/70 border border-slate-100 p-4 sm:p-5">
                <p className="text-sm sm:text-[15px] text-slate-800 leading-relaxed whitespace-pre-wrap">
                  {formattedPlainText || "Tidak ada teks yang terdeteksi."}
                </p>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
