import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex-1 flex flex-col items-center justify-center px-4 py-16 text-center">
      <div className="max-w-md space-y-4">
        <p className="text-sm font-mono font-semibold text-indigo-600">404</p>
        <h1 className="text-2xl font-bold text-slate-900">
          Halaman Tidak Ditemukan
        </h1>
        <p className="text-sm text-slate-600">
          Maaf, halaman yang Anda cari tidak tersedia.
        </p>
        <Link
          href="/"
          className="inline-flex items-center justify-center rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 transition-colors"
        >
          Kembali ke Beranda
        </Link>
      </div>
    </main>
  );
}
