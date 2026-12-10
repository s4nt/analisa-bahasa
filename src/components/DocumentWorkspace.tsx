import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Loader2,
  MessageSquare,
  Search,
  Send,
  Table2,
} from 'lucide-react';
import type { DocumentMessage, DocumentRecord } from '../types';
import { SmartSearchPanel } from './SmartSearchPanel';

export type WorkspaceTab = 'summary' | 'structure' | 'qa' | 'search';

interface DocumentWorkspaceProps {
  doc: DocumentRecord;
  allDocs: DocumentRecord[];
  activeTab: WorkspaceTab;
  onTabChange: (tab: WorkspaceTab) => void;
  highlightedRef: string | null;
  onJumpToResult: (docId: string, sectionRef: string) => void;
  messages: DocumentMessage[];
  loadingMessages: boolean;
  onSendQuestion: (question: string) => Promise<void>;
}

export const DocumentWorkspace: React.FC<DocumentWorkspaceProps> = ({
  doc,
  allDocs,
  activeTab,
  onTabChange,
  highlightedRef,
  onJumpToResult,
  messages,
  loadingMessages,
  onSendQuestion,
}) => {
  const [questionInput, setQuestionInput] = useState('');
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);

  useEffect(() => {
    if (activeTab === 'structure' && highlightedRef) {
      const targetId = `sec-${highlightedRef.replace(/[^a-zA-Z0-9]/g, '_')}`;
      const el = document.getElementById(targetId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }, [activeTab, highlightedRef]);

  const handleSubmitQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = questionInput.trim();
    if (!q || asking) return;
    setAsking(true);
    setAskError(null);
    setQuestionInput('');
    try {
      await onSendQuestion(q);
    } catch (err) {
      setAskError(err instanceof Error ? err.message : 'Gagal mengirim pertanyaan.');
      setQuestionInput(q);
    } finally {
      setAsking(false);
    }
  };

  const suggestedPrompts = [
    'Apa kesimpulan dan rekomendasi paling penting dari dokumen ini?',
    'Sebutkan seluruh angka, target, atau tenggat waktu utama yang tercantum.',
    'Apakah ada risiko atau kendala yang perlu ditindaklanjuti?',
  ];

  return (
    <div className="max-w-5xl mx-auto px-6 py-6 space-y-6">
      {/* Segmented Workspace Tab Bar */}
      <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3 overflow-x-auto">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => onTabChange('summary')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'summary'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Ringkasan &amp; Poin
          </button>

          <button
            type="button"
            onClick={() => onTabChange('structure')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'structure'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Table2 className="w-3.5 h-3.5" />
            Tabel &amp; Bagian ({doc.tables.length + doc.sections.length})
          </button>

          <button
            type="button"
            onClick={() => onTabChange('qa')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'qa'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            Tanya Jawab
          </button>

          <button
            type="button"
            onClick={() => onTabChange('search')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'search'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            Pencarian Pintar
          </button>
        </div>

        {doc.topics.length > 0 && (
          <p className="hidden lg:block text-xs text-slate-500 dark:text-slate-400 truncate max-w-sm">
            {doc.topics.slice(0, 4).join(' · ')}
          </p>
        )}
      </div>

      {/* TAB 1: Summary & Key Points */}
      {activeTab === 'summary' && (
        <div className="space-y-8">
          {/* Executive Summary */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Ringkasan Eksekutif
            </h2>
            <div className="text-sm sm:text-[15px] text-slate-700 dark:text-slate-300 leading-relaxed space-y-3 whitespace-pre-line">
              {doc.executiveSummary}
            </div>
          </section>

          {/* Metrics Grid */}
          {doc.metrics.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Metrik &amp; Fakta Terukur
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {doc.metrics.length} entri
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {doc.metrics.map((m, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-2"
                  >
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {m.label}
                    </p>
                    <p className="text-lg font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                      {m.value}
                    </p>
                    <button
                      type="button"
                      onClick={() => onJumpToResult(doc.docId, m.ref)}
                      className="text-left text-[11px] font-mono text-blue-600 dark:text-blue-400 hover:underline self-start"
                    >
                      Sumber: {m.ref}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Key Points */}
          {doc.keyPoints.length > 0 && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Poin Utama Dokumen
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {doc.keyPoints.length} poin
                </span>
              </div>
              <ol className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                {doc.keyPoints.map((pt, idx) => (
                  <li key={idx} className="py-3 first:pt-0 last:pb-0 flex items-start gap-3">
                    <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500 pt-0.5 shrink-0">
                      {String(idx + 1).padStart(2, '0')}.
                    </span>
                    <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                      {pt}
                    </p>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      )}

      {/* TAB 2: Extracted Tables & Indexed Sections */}
      {activeTab === 'structure' && (
        <div className="space-y-8">
          {doc.tables.length > 0 && (
            <section className="space-y-4">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Tabel Data Terstruktur ({doc.tables.length})
              </h2>
              <div className="space-y-5">
                {doc.tables.map((tbl, tIdx) => (
                  <div
                    key={tIdx}
                    id={`sec-${tbl.ref.replace(/[^a-zA-Z0-9]/g, '_')}`}
                    className={`rounded-xl border bg-white dark:bg-slate-900 overflow-hidden transition-colors ${
                      highlightedRef && tbl.ref.toLowerCase() === highlightedRef.toLowerCase()
                        ? 'border-blue-600 ring-2 ring-blue-600/20'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-4 px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/80">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {tbl.title}
                      </h3>
                      <span className="text-xs font-mono text-slate-500 dark:text-slate-400 shrink-0">
                        {tbl.ref}
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs sm:text-sm">
                        {tbl.headers.length > 0 && (
                          <thead>
                            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
                              {tbl.headers.map((h, hIdx) => (
                                <th
                                  key={hIdx}
                                  className="px-4 py-2.5 font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                                >
                                  {h}
                                </th>
                              ))}
                            </tr>
                          </thead>
                        )}
                        <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                          {tbl.rows.map((row, rIdx) => (
                            <tr
                              key={rIdx}
                              className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                            >
                              {row.cells.map((cell, cIdx) => {
                                const isNumeric = /^[\d.,Rp$%\-\s+]+$/.test(cell.trim()) && /\d/.test(cell);
                                return (
                                  <td
                                    key={cIdx}
                                    className={`px-4 py-2.5 text-slate-700 dark:text-slate-300 ${
                                      isNumeric ? 'font-mono tabular-nums' : ''
                                    }`}
                                  >
                                    {cell}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Indeks Bagian Dokumen ({doc.sections.length})
            </h2>
            {doc.sections.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Tidak ada pemecahan bagian tambahan pada dokumen ini.
              </p>
            ) : (
              <div className="space-y-3">
                {doc.sections.map((sec) => {
                  const isHighlighted =
                    Boolean(highlightedRef) &&
                    sec.ref.toLowerCase().includes((highlightedRef || '').toLowerCase());
                  return (
                    <div
                      key={sec.id}
                      id={`sec-${sec.ref.replace(/[^a-zA-Z0-9]/g, '_')}`}
                      className={`rounded-xl border bg-white dark:bg-slate-900 p-5 space-y-2 transition-colors ${
                        isHighlighted
                          ? 'border-blue-600 ring-2 ring-blue-600/20'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-4">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {sec.heading}
                        </h3>
                        <span className="text-xs font-mono text-blue-600 dark:text-blue-400 shrink-0">
                          {sec.ref}
                        </span>
                      </div>
                      {sec.summary && (
                        <p className="text-xs font-medium text-slate-700 dark:text-slate-300 leading-relaxed">
                          {sec.summary}
                        </p>
                      )}
                      {sec.content && (
                        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed whitespace-pre-line">
                          {sec.content}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: Grounded Q&A */}
      {activeTab === 'qa' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col min-h-[480px]">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Tanya Jawab Berbasis Dokumen
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Setiap jawaban mengutip sumber langsung dari isi dokumen ini.
              </p>
            </div>
          </div>

          <div className="flex-1 p-5 space-y-4 overflow-y-auto max-h-[520px]">
            {loadingMessages && (
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin" />
                Memuat riwayat tanya jawab...
              </div>
            )}

            {!loadingMessages && messages.length === 0 && (
              <div className="space-y-4 py-4">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Ajukan pertanyaan spesifik mengenai angka, klausul, kesimpulan, atau detail isi dokumen.
                </p>
                <div className="flex flex-wrap gap-2">
                  {suggestedPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => setQuestionInput(prompt)}
                      className="text-left text-xs px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-blue-500 transition-colors"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg) => (
              <div
                key={msg.messageId}
                className={`flex flex-col ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed space-y-2 ${
                    msg.role === 'user'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  <p className="whitespace-pre-line">{msg.content}</p>
                  {msg.role === 'assistant' && msg.citations.length > 0 && (
                    <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono">
                      <span className="text-slate-500 dark:text-slate-400">Rujukan:</span>
                      {msg.citations.map((cit, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => onJumpToResult(doc.docId, cit)}
                          className="text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          {cit}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {asking && (
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-blue-600 dark:text-blue-400" />
                Menyusun jawaban dari dokumen...
              </div>
            )}
          </div>

          {askError && (
            <div className="mx-5 mb-2 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {askError}
            </div>
          )}

          <form
            onSubmit={(e) => void handleSubmitQuestion(e)}
            className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2.5"
          >
            <input
              type="text"
              value={questionInput}
              onChange={(e) => setQuestionInput(e.target.value)}
              placeholder="Tulis pertanyaan tentang isi dokumen ini..."
              className="flex-1 px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
            />
            <button
              type="submit"
              disabled={asking || questionInput.trim().length === 0}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              Kirim
            </button>
          </form>
        </div>
      )}

      {/* TAB 4: Smart Search */}
      {activeTab === 'search' && (
        <SmartSearchPanel
          activeDoc={doc}
          allDocs={allDocs}
          onJumpToResult={onJumpToResult}
        />
      )}
    </div>
  );
};
