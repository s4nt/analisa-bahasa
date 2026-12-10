import React, { useRef, useState } from 'react';
import {
  Cloud,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Loader2,
  Presentation,
  Upload,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { GoogleSignInButton } from './GoogleSignInButton';

interface UploadHubProps {
  analyzing: boolean;
  analyzingLabel: string;
  uploadError: string | null;
  user: User | null;
  driveConnected: boolean;
  onUploadFile: (file: File) => Promise<void>;
  onOpenDrivePicker: () => void;
  onConnectGoogle: () => Promise<void>;
}

const ACCEPTED_EXT = '.pdf,.docx,.xlsx,.pptx';

export const UploadHub: React.FC<UploadHubProps> = ({
  analyzing,
  analyzingLabel,
  uploadError,
  user,
  driveConnected,
  onUploadFile,
  onOpenDrivePicker,
  onConnectGoogle,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || analyzing) return;
    const file = fileList[0];
    await onUploadFile(file);
  };

  return (
    <div className="max-w-4xl mx-auto px-6 py-10 space-y-8">
      <div className="space-y-2 max-w-2xl">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 [text-wrap:balance]">
          Analisis dan ringkas dokumen kerja secara menyeluruh
        </h1>
        <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
          Unggah berkas PDF, Word, Excel, atau presentasi dari perangkat maupun Google Drive. Setiap ringkasan, tabel, dan jawaban merujuk langsung ke bagian asli dokumen.
        </p>
      </div>

      {/* Primary Upload & Drive Import Split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!analyzing) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void handleFiles(e.dataTransfer.files);
          }}
          className={`lg:col-span-2 rounded-xl border p-8 flex flex-col items-center justify-center text-center transition-colors ${
            dragging
              ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
              : 'border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPTED_EXT}
            className="hidden"
            onChange={(e) => {
              void handleFiles(e.target.files);
              e.target.value = '';
            }}
          />

          {analyzing ? (
            <div className="py-6 space-y-3 flex flex-col items-center">
              <Loader2 className="w-8 h-8 text-blue-600 dark:text-blue-400 animate-spin" />
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {analyzingLabel || 'Sedang menganalisis dokumen...'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm">
                Mengekstrak ringkasan terstruktur, metrik utama, tabel, dan indeks pencarian pintar.
              </p>
            </div>
          ) : (
            <div className="py-4 space-y-4 flex flex-col items-center">
              <div className="w-11 h-11 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-900 flex items-center justify-center text-blue-600 dark:text-blue-400">
                <Upload className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Seret dokumen ke area ini atau pilih berkas
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  PDF · DOCX · XLSX · PPTX · Maks. 30 MB (50 MB via Drive)
                </p>
              </div>
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap"
              >
                Pilih Berkas Dokumen
              </button>
            </div>
          )}
        </div>

        {/* Cloud Storage / Google Drive Card */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col justify-between gap-5">
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100">
              <Cloud className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <h2 className="text-sm font-semibold">Integrasi Cloud Storage</h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Impor langsung dari Google Drive (PDF, Word, Excel, Slide, Google Docs/Sheets/Slides) dan simpan hasil analisis ke akun cloud Anda agar dapat diakses di perangkat mana saja.
            </p>
          </div>

          <div className="space-y-2.5">
            {driveConnected ? (
              <button
                type="button"
                disabled={analyzing}
                onClick={onOpenDrivePicker}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <FolderOpen className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                Telusuri Google Drive
              </button>
            ) : (
              <GoogleSignInButton
                onClick={() => void onConnectGoogle()}
                disabled={analyzing}
                label={user ? 'Hubungkan Google Drive' : 'Sign in with Google'}
                className="w-full"
              />
            )}
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {user
                ? `Tersinkronisasi ke cloud sebagai ${user.email || user.displayName}`
                : 'Masuk dengan Google untuk menyinkronkan pustaka dokumen lintas perangkat.'}
            </p>
          </div>
        </div>
      </div>

      {uploadError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-700 dark:text-red-300"
        >
          {uploadError}
        </div>
      )}

      {/* Supported Formats & Grounded Workflow */}
      <div className="border-t border-slate-200 dark:border-slate-800 pt-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
              <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>Dokumen PDF</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Laporan tahunan, kontrak, jurnal riset, dan modul PDF multi-halaman dengan rujukan halaman.
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
              <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span>Word (.docx)</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Proposal, SOP, notulen rapat, dan naskah Word beserta ekstraksi bagian dan poin tindak lanjut.
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
              <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Excel (.xlsx)</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Laporan keuangan, anggaran, dan data tabular per sheet dengan angka presisi dan ringkasan tren.
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
              <Presentation className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>Presentasi (.pptx)</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Pitch deck, materi kuliah, dan dek manajemen per slide lengkap dengan catatan inti tiap slide.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
