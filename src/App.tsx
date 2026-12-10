import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Cloud,
  Download,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Plus,
  Presentation,
  Search,
  Star,
  Sun,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { ConfirmDialog } from './components/ConfirmDialog';
import { DocumentWorkspace, WorkspaceTab } from './components/DocumentWorkspace';
import { DrivePickerModal } from './components/DrivePickerModal';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { SmartSearchPanel } from './components/SmartSearchPanel';
import { UploadHub } from './components/UploadHub';
import {
  buildPdfBlob,
  buildWordBlob,
  downloadBlob,
  uploadReportToGoogleDrive,
} from './lib/exportDoc';
import { parseJsonResponse } from './lib/http';
import {
  deleteDocumentAnalysis,
  fetchDocumentMessages,
  fetchUserDocuments,
  getCachedDriveToken,
  saveDocumentAnalysis,
  saveDocumentMessage,
  saveUserThemePreference,
  signInWithGoogleDrive,
  signOutUser,
  subscribeAuth,
  updateDocumentMeta,
  upsertUserProfile,
} from './lib/firebase';
import type {
  DocumentAnalysisPayload,
  DocumentMessage,
  DocumentRecord,
  DriveFileItem,
  SupportedFileType,
  ThemePreference,
} from './types';

function createSafeId(prefix: string): string {
  const randomPart = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${randomPart}`;
}

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatShortDate(ms: number): string {
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
  }).format(new Date(ms));
}

function FormatIcon({ type }: { type: SupportedFileType }) {
  switch (type) {
    case 'xlsx':
      return <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />;
    case 'pptx':
      return <Presentation className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />;
    default:
      return <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />;
  }
}

export default function App() {
  // Theme state (Auto dark mode synced to OS + user override)
  const [themePref, setThemePref] = useState<ThemePreference>(() => {
    try {
      const saved = localStorage.getItem('naskah-theme');
      if (saved === 'auto' || saved === 'light' || saved === 'dark') return saved;
    } catch {
      // ignore storage errors
    }
    return 'auto';
  });

  // Auth & Drive state
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [driveToken, setDriveToken] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  // Documents library & active workspace state
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [workspaceMode, setWorkspaceMode] = useState<'upload' | 'document' | 'global_search'>('upload');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('summary');
  const [highlightedRef, setHighlightedRef] = useState<string | null>(null);

  // Q&A messages per document
  const [messagesByDoc, setMessagesByDoc] = useState<Record<string, DocumentMessage[]>>({});
  const [loadingMessages, setLoadingMessages] = useState(false);

  // Sidebar filtering
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarFilter, setSidebarFilter] = useState<'all' | SupportedFileType>('all');
  const [sidebarQuery, setSidebarQuery] = useState('');

  // Upload & Drive analysis state
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzingLabel, setAnalyzingLabel] = useState('');
  const [analyzingDriveFileId, setAnalyzingDriveFileId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [driveModalOpen, setDriveModalOpen] = useState(false);

  // Export & confirmation modals
  const [deleteTarget, setDeleteTarget] = useState<DocumentRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [driveSaveFormat, setDriveSaveFormat] = useState<'pdf' | 'docx' | null>(null);
  const [savingToDrive, setSavingToDrive] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Apply theme to <html> and listen to system prefers-color-scheme when 'auto'
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const applyTheme = () => {
      const shouldDark =
        themePref === 'dark' || (themePref === 'auto' && media.matches);
      document.documentElement.classList.toggle('dark', shouldDark);
    };
    applyTheme();
    try {
      localStorage.setItem('naskah-theme', themePref);
    } catch {
      // ignore
    }
    media.addEventListener('change', applyTheme);
    return () => media.removeEventListener('change', applyTheme);
  }, [themePref]);

  // Global Cmd/Ctrl + K shortcut for Smart Search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (activeDocId && workspaceMode === 'document') {
          setActiveTab('search');
        } else {
          setWorkspaceMode('global_search');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeDocId, workspaceMode]);

  // Auto-dismiss toast
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  // Subscribe to Firebase Auth & sync cloud documents
  useEffect(() => {
    const unsubscribe = subscribeAuth(async (nextUser, token) => {
      setUser(nextUser);
      setDriveToken(token || getCachedDriveToken());
      setAuthReady(true);

      if (nextUser) {
        setLoadingDocs(true);
        try {
          const remoteTheme = await upsertUserProfile(nextUser, themePref);
          setThemePref(remoteTheme);
          const cloudDocs = await fetchUserDocuments(nextUser.uid);

          // Sync any guest documents created prior to sign-in
          setDocuments((prevGuestDocs) => {
            const guestOnly = prevGuestDocs.filter(
              (gd) => gd.ownerId === 'guest' && !cloudDocs.some((cd) => cd.docId === gd.docId)
            );
            if (guestOnly.length > 0) {
              void Promise.all(
                guestOnly.map((gd) => saveDocumentAnalysis(nextUser.uid, gd))
              ).catch((err) => console.error('Sync guest docs failed:', err));
            }
            const merged = [...guestOnly.map((g) => ({ ...g, ownerId: nextUser.uid })), ...cloudDocs];
            merged.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
            return merged;
          });
        } catch (err) {
          console.error('Failed loading cloud documents:', err);
        } finally {
          setLoadingDocs(false);
        }
      }
    });
    return unsubscribe;
  }, []);

  const activeDoc = useMemo(
    () => documents.find((d) => d.docId === activeDocId) || null,
    [documents, activeDocId]
  );

  // Load Q&A messages from Firestore when opening a cloud document
  useEffect(() => {
    if (!authReady || !user || !activeDocId) return;
    if (messagesByDoc[activeDocId]) return;

    let cancelled = false;
    setLoadingMessages(true);
    fetchDocumentMessages(user.uid, activeDocId)
      .then((msgs) => {
        if (!cancelled) {
          setMessagesByDoc((prev) => ({ ...prev, [activeDocId]: msgs }));
        }
      })
      .catch((err) => {
        console.error('Error loading messages:', err);
      })
      .finally(() => {
        if (!cancelled) setLoadingMessages(false);
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, user, activeDocId, messagesByDoc]);

  const handleThemeChange = (next: ThemePreference) => {
    setThemePref(next);
    if (user) {
      void saveUserThemePreference(user.uid, next).catch((err) =>
        console.error('Failed updating theme preference:', err)
      );
    }
  };

  const handleConnectGoogle = useCallback(async () => {
    setSigningIn(true);
    try {
      const { user: signedUser, accessToken } = await signInWithGoogleDrive();
      setUser(signedUser);
      setDriveToken(accessToken);
      setLoadingDocs(true);
      try {
        const remoteTheme = await upsertUserProfile(signedUser, themePref);
        setThemePref(remoteTheme);
        const cloudDocs = await fetchUserDocuments(signedUser.uid);
        setDocuments((prev) => {
          const guestOnly = prev.filter(
            (gd) => gd.ownerId === 'guest' && !cloudDocs.some((cd) => cd.docId === gd.docId)
          );
          if (guestOnly.length > 0) {
            void Promise.all(guestOnly.map((gd) => saveDocumentAnalysis(signedUser.uid, gd)));
          }
          const merged = [
            ...guestOnly.map((g) => ({ ...g, ownerId: signedUser.uid })),
            ...cloudDocs,
          ];
          merged.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
          return merged;
        });
      } finally {
        setLoadingDocs(false);
      }
      setToast({
        type: 'success',
        message: 'Terhubung ke akun Google dan Google Drive.',
      });
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal masuk dengan Google.',
      });
    } finally {
      setSigningIn(false);
    }
  }, [themePref]);

  const handleSignOut = async () => {
    await signOutUser();
    setUser(null);
    setDriveToken(null);
    setDocuments([]);
    setMessagesByDoc({});
    setActiveDocId(null);
    setWorkspaceMode('upload');
  };

  const persistNewAnalysis = async (payload: {
    fileName: string;
    fileType: SupportedFileType;
    mimeType: string;
    fileSize: number;
    source: 'upload' | 'google_drive';
    driveFileId: string;
    analysis: DocumentAnalysisPayload;
  }) => {
    const docId = createSafeId('doc');
    const now = Date.now();
    const baseRecord: DocumentRecord = {
      docId,
      ownerId: user?.uid || 'guest',
      fileName: payload.fileName,
      fileType: payload.fileType,
      mimeType: payload.mimeType,
      fileSize: payload.fileSize,
      source: payload.source,
      driveFileId: payload.driveFileId,
      starred: false,
      createdAtMs: now,
      updatedAtMs: now,
      ...payload.analysis,
    };

    if (user) {
      const saved = await saveDocumentAnalysis(user.uid, baseRecord);
      setDocuments((prev) => [saved, ...prev]);
    } else {
      setDocuments((prev) => [baseRecord, ...prev]);
    }

    setActiveDocId(docId);
    setWorkspaceMode('document');
    setActiveTab('summary');
    setHighlightedRef(null);
  };

  const handleUploadFile = async (file: File) => {
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (!ext || !['pdf', 'docx', 'xlsx', 'pptx'].includes(ext)) {
      setUploadError(
        'Format berkas tidak didukung. Unggah berkas PDF (.pdf), Word (.docx), Excel (.xlsx), atau PowerPoint (.pptx).'
      );
      return;
    }
    if (file.size > 30 * 1024 * 1024) {
      setUploadError('Ukuran berkas melebihi batas unggahan langsung 30 MB. Untuk berkas lebih besar, gunakan impor Google Drive.');
      return;
    }

    setUploadError(null);
    setAnalyzing(true);
    setAnalyzingLabel(`Menganalisis "${file.name}"...`);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const res = await fetch('/api/analyze', {
        method: 'POST',
        body: formData,
      });
      const data = await parseJsonResponse<{
        fileName?: string;
        fileType?: SupportedFileType;
        mimeType?: string;
        fileSize?: number;
        analysis?: DocumentAnalysisPayload;
        error?: string;
      }>(res);

      if (!res.ok || !data.analysis) {
        throw new Error(data.error || 'Gagal menganalisis dokumen.');
      }

      await persistNewAnalysis({
        fileName: data.fileName || file.name,
        fileType: data.fileType || (ext as SupportedFileType),
        mimeType: data.mimeType || file.type || 'application/octet-stream',
        fileSize: data.fileSize ?? file.size,
        source: 'upload',
        driveFileId: '',
        analysis: data.analysis,
      });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Terjadi kesalahan saat menganalisis dokumen.');
    } finally {
      setAnalyzing(false);
      setAnalyzingLabel('');
    }
  };

  const handleAnalyzeDriveFile = async (item: DriveFileItem) => {
    if (!driveToken) return;
    setUploadError(null);
    setAnalyzingDriveFileId(item.id);
    setAnalyzing(true);
    setAnalyzingLabel(`Mengunduh & menganalisis "${item.name}" dari Google Drive...`);

    try {
      const res = await fetch('/api/drive/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${driveToken}`,
        },
        body: JSON.stringify({ fileId: item.id }),
      });

      const data = await parseJsonResponse<{
        fileName?: string;
        fileType?: SupportedFileType;
        mimeType?: string;
        fileSize?: number;
        driveFileId?: string;
        analysis?: DocumentAnalysisPayload;
        error?: string;
      }>(res);

      if (!res.ok || !data.analysis) {
        throw new Error(data.error || 'Gagal menganalisis berkas Google Drive.');
      }

      await persistNewAnalysis({
        fileName: data.fileName || item.name,
        fileType: data.fileType || item.resolvedType,
        mimeType: data.mimeType || item.mimeType,
        fileSize: data.fileSize ?? item.sizeBytes,
        source: 'google_drive',
        driveFileId: data.driveFileId || item.id,
        analysis: data.analysis,
      });

      setDriveModalOpen(false);
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menganalisis berkas Google Drive.',
      });
    } finally {
      setAnalyzingDriveFileId(null);
      setAnalyzing(false);
      setAnalyzingLabel('');
    }
  };

  const handleToggleStar = async (docItem: DocumentRecord) => {
    const nextStarred = !docItem.starred;
    setDocuments((prev) =>
      prev.map((d) => (d.docId === docItem.docId ? { ...d, starred: nextStarred } : d))
    );
    if (user) {
      await updateDocumentMeta(user.uid, docItem.docId, { starred: nextStarred });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (user) {
        await deleteDocumentAnalysis(user.uid, deleteTarget.docId);
      }
      setDocuments((prev) => prev.filter((d) => d.docId !== deleteTarget.docId));
      if (activeDocId === deleteTarget.docId) {
        setActiveDocId(null);
        setWorkspaceMode('upload');
      }
      setToast({ type: 'success', message: `Dokumen "${deleteTarget.title}" dihapus.` });
      setDeleteTarget(null);
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menghapus dokumen.',
      });
    } finally {
      setDeleting(false);
    }
  };

  const handleSendQuestion = async (question: string) => {
    if (!activeDoc) return;
    const userMsgId = createSafeId('msg');
    const userMsg: DocumentMessage = {
      messageId: userMsgId,
      ownerId: user?.uid || 'guest',
      docId: activeDoc.docId,
      role: 'user',
      content: question,
      citations: [],
      createdAtMs: Date.now(),
    };

    const currentHistory = messagesByDoc[activeDoc.docId] || [];
    setMessagesByDoc((prev) => ({
      ...prev,
      [activeDoc.docId]: [...(prev[activeDoc.docId] || []), userMsg],
    }));

    if (user) {
      void saveDocumentMessage(user.uid, activeDoc.docId, userMsg).catch((err) =>
        console.error('Failed saving user message:', err)
      );
    }

    const res = await fetch('/api/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question,
        documentContext: {
          title: activeDoc.title,
          fileName: activeDoc.fileName,
          executiveSummary: activeDoc.executiveSummary,
          keyPoints: activeDoc.keyPoints,
          metrics: activeDoc.metrics,
          tables: activeDoc.tables,
          sections: activeDoc.sections,
        },
        history: currentHistory.slice(-6).map((m) => ({ role: m.role, content: m.content })),
      }),
    });

    const data = await parseJsonResponse<{
      answer?: string;
      citations?: string[];
      error?: string;
    }>(res);

    if (!res.ok || !data.answer) {
      throw new Error(data.error || 'Gagal mendapatkan jawaban dari model.');
    }

    const aiMsg: DocumentMessage = {
      messageId: createSafeId('msg'),
      ownerId: user?.uid || 'guest',
      docId: activeDoc.docId,
      role: 'assistant',
      content: data.answer,
      citations: data.citations || [],
      createdAtMs: Date.now(),
    };

    setMessagesByDoc((prev) => ({
      ...prev,
      [activeDoc.docId]: [...(prev[activeDoc.docId] || []), aiMsg],
    }));

    if (user) {
      void saveDocumentMessage(user.uid, activeDoc.docId, aiMsg).catch((err) =>
        console.error('Failed saving assistant message:', err)
      );
    }
  };

  const handleJumpToResult = (docId: string, sectionRef: string) => {
    setActiveDocId(docId);
    setWorkspaceMode('document');
    setActiveTab('structure');
    setHighlightedRef(sectionRef);
  };

  const handleExportPdf = () => {
    if (!activeDoc) return;
    const blob = buildPdfBlob(activeDoc);
    const baseName = activeDoc.title.replace(/[^a-zA-Z0-9_\-\s]/g, '').trim() || 'Ringkasan';
    downloadBlob(blob, `${baseName} - Ringkasan.pdf`);
    setToast({ type: 'success', message: 'Hasil analisis berhasil diekspor ke PDF.' });
  };

  const handleExportWord = async () => {
    if (!activeDoc) return;
    const blob = await buildWordBlob(activeDoc);
    const baseName = activeDoc.title.replace(/[^a-zA-Z0-9_\-\s]/g, '').trim() || 'Ringkasan';
    downloadBlob(blob, `${baseName} - Ringkasan.docx`);
    setToast({ type: 'success', message: 'Hasil analisis berhasil diekspor ke Word (.docx).' });
  };

  const handleConfirmSaveToDrive = async () => {
    if (!activeDoc || !driveSaveFormat || !driveToken) return;
    setSavingToDrive(true);
    try {
      const baseName = activeDoc.title.replace(/[^a-zA-Z0-9_\-\s]/g, '').trim() || 'Ringkasan';
      const isPdf = driveSaveFormat === 'pdf';
      const blob = isPdf ? buildPdfBlob(activeDoc) : await buildWordBlob(activeDoc);
      const mimeType = isPdf
        ? 'application/pdf'
        : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
      const filename = `${baseName} - Ringkasan.${isPdf ? 'pdf' : 'docx'}`;

      const uploaded = await uploadReportToGoogleDrive(blob, filename, mimeType, driveToken);
      setToast({
        type: 'success',
        message: `Berhasil disimpan ke Google Drive: ${uploaded.name}`,
      });
      setDriveSaveFormat(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan ke Google Drive.';
      setToast({
        type: 'error',
        message:
          msg === 'AUTH_EXPIRED'
            ? 'Sesi Google Drive berakhir. Silakan hubungkan kembali akun Google Anda.'
            : msg,
      });
    } finally {
      setSavingToDrive(false);
    }
  };

  const filteredDocuments = useMemo(() => {
    const q = sidebarQuery.trim().toLowerCase();
    return documents.filter((d) => {
      if (sidebarFilter !== 'all' && d.fileType !== sidebarFilter) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.fileName.toLowerCase().includes(q) ||
        d.topics.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [documents, sidebarFilter, sidebarQuery]);

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Workspace Sidebar (272px) */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[272px] shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col transition-transform duration-150 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand Header */}
        <div className="h-14 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              setWorkspaceMode('upload');
              setActiveDocId(null);
              setSidebarOpen(false);
            }}
            className="flex items-center gap-2.5 text-left focus:outline-none"
          >
            <div className="w-7 h-7 rounded-lg bg-blue-600 flex items-center justify-center text-white shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
              Naskah
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 lg:hidden"
            aria-label="Tutup panel samping"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Primary Actions */}
        <div className="p-3 space-y-2 border-b border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              setWorkspaceMode('upload');
              setActiveDocId(null);
              setSidebarOpen(false);
            }}
            className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" />
            Analisis Dokumen Baru
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setWorkspaceMode('global_search');
                setSidebarOpen(false);
              }}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              Cari Pintar
            </button>

            <button
              type="button"
              onClick={() => {
                setDriveModalOpen(true);
                setSidebarOpen(false);
              }}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <FolderOpen className="w-3.5 h-3.5 shrink-0" />
              Drive
            </button>
          </div>
        </div>

        {/* Library Search & Filter */}
        <div className="px-3 pt-3 pb-2 space-y-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={sidebarQuery}
              onChange={(e) => setSidebarQuery(e.target.value)}
              placeholder="Saring pustaka..."
              className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            {(
              [
                ['all', 'Semua'],
                ['pdf', 'PDF'],
                ['docx', 'Word'],
                ['xlsx', 'Excel'],
                ['pptx', 'Slide'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSidebarFilter(key)}
                className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  sidebarFilter === key
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Saved Documents List */}
        <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-1">
          {loadingDocs && (
            <div className="p-2 space-y-2">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-12 rounded-lg bg-slate-100 dark:bg-slate-800/60 animate-pulse"
                />
              ))}
            </div>
          )}

          {!loadingDocs && filteredDocuments.length === 0 && (
            <div className="px-3 py-6 text-center space-y-1">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Belum ada dokumen
              </p>
              <p className="text-[11px] text-slate-400 dark:text-slate-500">
                Unggah dokumen atau impor dari Google Drive untuk memulai.
              </p>
            </div>
          )}

          {!loadingDocs &&
            filteredDocuments.map((docItem) => {
              const isActive =
                workspaceMode === 'document' && activeDocId === docItem.docId;
              return (
                <div
                  key={docItem.docId}
                  className={`group rounded-lg px-2.5 py-2 transition-colors flex items-start justify-between gap-2 ${
                    isActive
                      ? 'bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-900'
                      : 'hover:bg-slate-100 dark:hover:bg-slate-800/60 border border-transparent'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveDocId(docItem.docId);
                      setWorkspaceMode('document');
                      setActiveTab('summary');
                      setHighlightedRef(null);
                      setSidebarOpen(false);
                    }}
                    className="flex items-start gap-2.5 min-w-0 flex-1 text-left"
                  >
                    <div className="mt-0.5">
                      <FormatIcon type={docItem.fileType} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {docItem.title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                        {docItem.fileType.toUpperCase()} · {formatFileSize(docItem.fileSize)} ·{' '}
                        {formatShortDate(docItem.updatedAtMs)}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggleStar(docItem)}
                      className={`p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700/70 transition-colors ${
                        docItem.starred
                          ? 'text-amber-500'
                          : 'text-slate-400 opacity-0 group-hover:opacity-100 focus:opacity-100'
                      }`}
                      aria-label={docItem.starred ? 'Hapus bintang' : 'Tandai penting'}
                    >
                      <Star
                        className="w-3.5 h-3.5"
                        fill={docItem.starred ? 'currentColor' : 'none'}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(docItem)}
                      className="p-1 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-200/70 dark:hover:bg-slate-700/70 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-colors"
                      aria-label={`Hapus ${docItem.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
        </div>

        {/* Bottom Theme & Cloud Account Panel */}
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-3 bg-slate-50/70 dark:bg-slate-900/90">
          {/* Auto / Light / Dark Mode Switcher */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Tema
            </span>
            <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => handleThemeChange('auto')}
                title="Otomatis mengikuti sistem"
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                  themePref === 'auto'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Monitor className="w-3 h-3" />
                Auto
              </button>
              <button
                type="button"
                onClick={() => handleThemeChange('light')}
                title="Mode terang"
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                  themePref === 'light'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Sun className="w-3 h-3" />
                Terang
              </button>
              <button
                type="button"
                onClick={() => handleThemeChange('dark')}
                title="Mode gelap"
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                  themePref === 'dark'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Moon className="w-3 h-3" />
                Gelap
              </button>
            </div>
          </div>

          {user ? (
            <div className="flex items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2 min-w-0">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'Profil Pengguna'}
                    referrerPolicy="no-referrer"
                    className="w-7 h-7 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                ) : (
                  <div className="w-7 h-7 rounded-full bg-blue-600 text-white text-xs font-semibold flex items-center justify-center shrink-0">
                    {(user.displayName || user.email || 'U')[0].toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                    {user.displayName || 'Pengguna Cloud'}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate flex items-center gap-1">
                    <Cloud className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
                    {driveToken ? 'Cloud & Drive Aktif' : 'Cloud Tersinkron'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors shrink-0"
                aria-label="Keluar akun"
                title="Keluar"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <GoogleSignInButton
              onClick={() => void handleConnectGoogle()}
              disabled={signingIn}
              label={signingIn ? 'Menghubungkan...' : 'Sign in with Google'}
              className="w-full h-9 text-xs"
            />
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract */}
        <header className="h-14 px-4 sm:px-6 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 lg:hidden"
              aria-label="Buka navigasi dokumen"
            >
              <Menu className="w-5 h-5" />
            </button>

            {workspaceMode === 'document' && activeDoc ? (
              <div className="min-w-0">
                <h1 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {activeDoc.title}
                </h1>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                  {activeDoc.fileType.toUpperCase()} · {formatFileSize(activeDoc.fileSize)} ·{' '}
                  {activeDoc.source === 'google_drive' ? 'Google Drive' : 'Unggahan Lokal'}
                </p>
              </div>
            ) : workspaceMode === 'global_search' ? (
              <h1 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                Pencarian Pintar Lintas Dokumen
              </h1>
            ) : (
              <h1 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                Ruang Analisis Dokumen
              </h1>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {workspaceMode === 'document' && activeDoc ? (
              <>
                <button
                  type="button"
                  onClick={handleExportPdf}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Ekspor</span> PDF
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportWord()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Ekspor</span> Word
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!driveToken) {
                      void handleConnectGoogle();
                    } else {
                      setDriveSaveFormat('pdf');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <UploadCloud className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Simpan ke</span> Drive
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setDriveModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                Impor Google Drive
              </button>
            )}
          </div>
        </header>

        {/* Feedback Banner */}
        {toast && (
          <div
            role="status"
            className={`mx-6 mt-4 px-4 py-2.5 rounded-lg border text-xs font-medium flex items-center justify-between gap-3 ${
              toast.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
                : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-800 dark:text-red-200'
            }`}
          >
            <span>{toast.message}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/5"
              aria-label="Tutup pemberitahuan"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Viewport Body */}
        <main className="flex-1 overflow-y-auto">
          {workspaceMode === 'document' && activeDoc ? (
            <DocumentWorkspace
              doc={activeDoc}
              allDocs={documents}
              activeTab={activeTab}
              onTabChange={setActiveTab}
              highlightedRef={highlightedRef}
              onJumpToResult={handleJumpToResult}
              messages={messagesByDoc[activeDoc.docId] || []}
              loadingMessages={loadingMessages}
              onSendQuestion={handleSendQuestion}
            />
          ) : workspaceMode === 'global_search' ? (
            <div className="max-w-4xl mx-auto px-6 py-8">
              {documents.length === 0 ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Belum ada dokumen di pustaka untuk dicari
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Analisis minimal satu berkas PDF, Word, Excel, atau Presentasi terlebih dahulu.
                  </p>
                  <button
                    type="button"
                    onClick={() => setWorkspaceMode('upload')}
                    className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap"
                  >
                    Unggah Dokumen Pertama
                  </button>
                </div>
              ) : (
                <SmartSearchPanel
                  activeDoc={null}
                  allDocs={documents}
                  onJumpToResult={handleJumpToResult}
                />
              )}
            </div>
          ) : (
            <UploadHub
              analyzing={analyzing}
              analyzingLabel={analyzingLabel}
              uploadError={uploadError}
              user={user}
              driveConnected={Boolean(driveToken)}
              onUploadFile={handleUploadFile}
              onOpenDrivePicker={() => setDriveModalOpen(true)}
              onConnectGoogle={handleConnectGoogle}
            />
          )}
        </main>
      </div>

      {/* Google Drive Browser Modal */}
      <DrivePickerModal
        open={driveModalOpen}
        accessToken={driveToken}
        analyzingFileId={analyzingDriveFileId}
        onClose={() => setDriveModalOpen(false)}
        onConnectDrive={handleConnectGoogle}
        onSelectDriveFile={handleAnalyzeDriveFile}
      />

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Dokumen dari Pustaka?"
        description={
          deleteTarget
            ? `Dokumen "${deleteTarget.title}" beserta ringkasan dan riwayat tanya jawabnya akan dihapus secara permanen.`
            : ''
        }
        confirmLabel="Hapus Permanen"
        destructive
        busy={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* Save Report to Google Drive Confirmation Dialog */}
      {driveSaveFormat && activeDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="drive-export-title"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <h3
                id="drive-export-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                Simpan Ringkasan ke Google Drive?
              </h3>
              <button
                type="button"
                onClick={() => setDriveSaveFormat(null)}
                disabled={savingToDrive}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                aria-label="Tutup dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Aplikasi akan membuat berkas laporan baru untuk{' '}
              <span className="font-medium text-slate-900 dark:text-slate-100">
                &ldquo;{activeDoc.title}&rdquo;
              </span>{' '}
              dan menyimpannya ke Google Drive Anda.
            </p>

            <div className="space-y-1.5">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Pilih Format Ekspor
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDriveSaveFormat('pdf')}
                  className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                    driveSaveFormat === 'pdf'
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  Laporan PDF (.pdf)
                </button>
                <button
                  type="button"
                  onClick={() => setDriveSaveFormat('docx')}
                  className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                    driveSaveFormat === 'docx'
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  Dokumen Word (.docx)
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDriveSaveFormat(null)}
                disabled={savingToDrive}
                className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmSaveToDrive()}
                disabled={savingToDrive}
                className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
              >
                {savingToDrive ? 'Menyimpan...' : 'Simpan ke Drive'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
