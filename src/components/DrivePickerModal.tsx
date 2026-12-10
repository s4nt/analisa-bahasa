import React, { useEffect, useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Loader2,
  Presentation,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { listDriveDocuments } from '../lib/driveApi';
import type { DriveFileItem, SupportedFileType } from '../types';
import { GoogleSignInButton } from './GoogleSignInButton';

interface DrivePickerModalProps {
  open: boolean;
  accessToken: string | null;
  analyzingFileId: string | null;
  onClose: () => void;
  onConnectDrive: () => Promise<void>;
  onSelectDriveFile: (file: DriveFileItem) => Promise<void>;
}

function formatFileSize(bytes: number): string {
  if (!bytes) return 'Google Docs';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatModDate(iso: string): string {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

function FileTypeIcon({ type }: { type: SupportedFileType }) {
  switch (type) {
    case 'xlsx':
      return <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />;
    case 'pptx':
      return <Presentation className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />;
    default:
      return <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />;
  }
}

export const DrivePickerModal: React.FC<DrivePickerModalProps> = ({
  open,
  accessToken,
  analyzingFileId,
  onClose,
  onConnectDrive,
  onSelectDriveFile,
}) => {
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [connecting, setConnecting] = useState(false);

  const loadFiles = async (token: string, queryText: string) => {
    setLoading(true);
    setError(null);
    try {
      const items = await listDriveDocuments(token, queryText);
      setFiles(items);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat Google Drive.';
      if (msg === 'AUTH_EXPIRED') {
        setError('Sesi akses Google Drive telah berakhir. Silakan hubungkan kembali.');
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && accessToken) {
      void loadFiles(accessToken, '');
    }
  }, [open, accessToken]);

  if (!open) return null;

  const handleConnect = async () => {
    setConnecting(true);
    setError(null);
    try {
      await onConnectDrive();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghubungkan Google Drive.');
    } finally {
      setConnecting(false);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (accessToken) {
      void loadFiles(accessToken, searchTerm);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drive-modal-title"
    >
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col max-h-[82vh]">
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <FolderOpen className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
            <h2
              id="drive-modal-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate"
            >
              Impor Dokumen dari Google Drive
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Tutup jendela Google Drive"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!accessToken ? (
          <div className="p-8 text-center space-y-4">
            <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto leading-relaxed">
              Masuk dengan akun Google Anda untuk mengakses berkas PDF, Word, Excel, dan Presentasi langsung dari Google Drive serta menyimpan hasil ekspor analisis.
            </p>
            <div className="flex justify-center">
              <GoogleSignInButton
                onClick={handleConnect}
                disabled={connecting}
                label={connecting ? 'Menghubungkan...' : 'Sign in with Google'}
              />
            </div>
            {error && (
              <p className="text-xs text-red-600 dark:text-red-400">{error}</p>
            )}
          </div>
        ) : (
          <>
            <form
              onSubmit={handleSearchSubmit}
              className="flex items-center gap-2 px-6 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60"
            >
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Cari nama dokumen di Google Drive..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="px-3.5 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                Cari
              </button>
              <button
                type="button"
                onClick={() => void loadFiles(accessToken, searchTerm)}
                disabled={loading}
                className="p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-lg transition-colors shrink-0"
                aria-label="Segarkan daftar Drive"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </form>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-200/80 dark:divide-slate-800/80">
              {error && (
                <div className="p-4 m-4 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-lg flex items-center justify-between gap-3">
                  <span className="text-sm text-red-700 dark:text-red-300">{error}</span>
                  <GoogleSignInButton
                    onClick={handleConnect}
                    label="Hubungkan Ulang"
                    className="h-8 text-xs"
                  />
                </div>
              )}

              {loading && (
                <div className="p-6 space-y-3">
                  {[1, 2, 3, 4].map((row) => (
                    <div
                      key={row}
                      className="h-11 rounded-lg bg-slate-100 dark:bg-slate-800/60 animate-pulse"
                    />
                  ))}
                </div>
              )}

              {!loading && !error && files.length === 0 && (
                <div className="p-10 text-center space-y-2">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Tidak ada dokumen yang cocok di Google Drive
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Pastikan Anda memiliki berkas PDF, Word (.docx), Excel (.xlsx), Presentasi (.pptx), atau Google Docs/Sheets/Slides.
                  </p>
                </div>
              )}

              {!loading &&
                files.map((item) => {
                  const isAnalyzing = analyzingFileId === item.id;
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-4 px-6 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <FileTypeIcon type={item.resolvedType} />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {item.name}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums flex items-center gap-1.5">
                            <span>{item.resolvedType.toUpperCase()}</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatFileSize(item.sizeBytes)}</span>
                            {item.modifiedTime && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{formatModDate(item.modifiedTime)}</span>
                              </>
                            )}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(analyzingFileId)}
                        onClick={() => void onSelectDriveFile(item)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        {isAnalyzing ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Menganalisis...
                          </>
                        ) : (
                          'Analisis'
                        )}
                      </button>
                    </div>
                  );
                })}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
