import React, { useMemo, useState } from 'react';
import { ArrowRight, Loader2, Search, Sparkles } from 'lucide-react';
import { parseJsonResponse } from '../lib/http';
import type { DocumentRecord, SmartSearchHit } from '../types';

interface SmartSearchPanelProps {
  activeDoc: DocumentRecord | null;
  allDocs: DocumentRecord[];
  onJumpToResult: (docId: string, sectionRef: string) => void;
}

function highlightMatches(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q || q.length < 2) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(regex);
  return parts.map((part, idx) =>
    regex.test(part) ? (
      <mark
        key={idx}
        className="bg-amber-200/80 dark:bg-amber-500/30 text-slate-900 dark:text-amber-100 rounded px-0.5"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export const SmartSearchPanel: React.FC<SmartSearchPanelProps> = ({
  activeDoc,
  allDocs,
  onJumpToResult,
}) => {
  const [queryText, setQueryText] = useState('');
  const [scope, setScope] = useState<'current' | 'library'>(activeDoc ? 'current' : 'library');
  const [semanticHits, setSemanticHits] = useState<SmartSearchHit[]>([]);
  const [searchingAi, setSearchingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [hasRunAi, setHasRunAi] = useState(false);

  const targetDocs = useMemo(() => {
    if (scope === 'current' && activeDoc) return [activeDoc];
    return allDocs;
  }, [scope, activeDoc, allDocs]);

  // Instant zero-latency exact/keyword matches across indexed sections, keyPoints, and tables
  const instantHits = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    if (q.length < 2) return [];

    const hits: Array<{
      id: string;
      docId: string;
      docTitle: string;
      fileType: string;
      sectionRef: string;
      heading: string;
      snippet: string;
    }> = [];

    for (const doc of targetDocs) {
      for (const sec of doc.sections || []) {
        const hay = `${sec.heading}\n${sec.summary}\n${sec.content}`.toLowerCase();
        if (hay.includes(q)) {
          const sourceText = sec.content || sec.summary;
          const idx = sourceText.toLowerCase().indexOf(q);
          const start = Math.max(0, idx - 70);
          const end = Math.min(sourceText.length, (idx >= 0 ? idx : 0) + 180);
          const snippet =
            (start > 0 ? '...' : '') +
            sourceText.slice(start, end) +
            (end < sourceText.length ? '...' : '');
          hits.push({
            id: `${doc.docId}_${sec.id}`,
            docId: doc.docId,
            docTitle: doc.title,
            fileType: doc.fileType,
            sectionRef: sec.ref,
            heading: sec.heading,
            snippet,
          });
        }
      }

      for (const tbl of doc.tables || []) {
        const tblHay = `${tbl.title} ${tbl.headers.join(' ')} ${tbl.rows
          .map((r) => r.cells.join(' '))
          .join(' ')}`.toLowerCase();
        if (tblHay.includes(q)) {
          hits.push({
            id: `${doc.docId}_tbl_${tbl.title}`,
            docId: doc.docId,
            docTitle: doc.title,
            fileType: doc.fileType,
            sectionRef: tbl.ref,
            heading: `Tabel: ${tbl.title}`,
            snippet: tbl.rows
              .slice(0, 2)
              .map((r) => r.cells.join(' · '))
              .join(' | '),
          });
        }
      }
    }

    return hits.slice(0, 15);
  }, [queryText, targetDocs]);

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (queryText.trim().length < 2 || targetDocs.length === 0) return;

    setSearchingAi(true);
    setAiError(null);
    setHasRunAi(true);

    try {
      const res = await fetch('/api/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: queryText.trim(),
          documents: targetDocs.map((d) => ({
            docId: d.docId,
            title: d.title,
            fileType: d.fileType,
            executiveSummary: d.executiveSummary,
            sections: d.sections,
          })),
        }),
      });
      const data = await parseJsonResponse<{ results?: SmartSearchHit[]; error?: string }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menjalankan pencarian semantik.');
      }
      setSemanticHits(Array.isArray(data.results) ? data.results : []);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Gagal menjalankan pencarian pintar.');
    } finally {
      setSearchingAi(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Pencarian Pintar Dokumen
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Ketik kata kunci untuk pencocokan instan atau jalankan pencarian semantik AI untuk menemukan konsep terkait.
          </p>
        </div>

        {activeDoc && allDocs.length > 1 && (
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
            <button
              type="button"
              onClick={() => setScope('current')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                scope === 'current'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Dokumen Ini
            </button>
            <button
              type="button"
              onClick={() => setScope('library')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                scope === 'library'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Semua Dokumen ({allDocs.length})
            </button>
          </div>
        )}
      </div>

      <form onSubmit={(e) => void handleSemanticSearch(e)} className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Cari angka, topik, klausul, biaya operasional, atau konsep..."
            className="w-full pl-10 pr-4 py-2.5 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
          />
        </div>
        <button
          type="submit"
          disabled={searchingAi || queryText.trim().length < 2 || targetDocs.length === 0}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          {searchingAi ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Mencari...
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              Cari Semantik AI
            </>
          )}
        </button>
      </form>

      {aiError && (
        <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          {aiError}
        </div>
      )}

      {/* AI Semantic Results */}
      {hasRunAi && !searchingAi && (
        <div className="space-y-3">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Hasil Pencarian Semantik AI
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {semanticHits.length} temuan
            </span>
          </div>

          {semanticHits.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-3">
              Tidak ditemukan bagian yang relevan secara semantik untuk kueri tersebut.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900">
              {semanticHits.map((hit, idx) => (
                <button
                  key={`${hit.docId}_${hit.sectionRef}_${idx}`}
                  type="button"
                  onClick={() => onJumpToResult(hit.docId, hit.sectionRef)}
                  className="w-full text-left p-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors flex items-start justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      <span className="font-semibold text-blue-600 dark:text-blue-400">
                        {hit.sectionRef}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate max-w-[260px]">{hit.docTitle}</span>
                      <span aria-hidden="true">·</span>
                      <span>Relevansi {hit.score}%</span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {hit.heading}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {hit.excerpt}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {hit.relevanceReason}
                    </p>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Instant Keyword Results */}
      {queryText.trim().length >= 2 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Pencocokan Kata Kunci Instan
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {instantHits.length} kecocokan
            </span>
          </div>

          {instantHits.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-2">
              Tidak ada kecocokan kata persis. Gunakan tombol &ldquo;Cari Semantik AI&rdquo; untuk mencari berdasarkan makna.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900">
              {instantHits.map((hit) => (
                <button
                  key={hit.id}
                  type="button"
                  onClick={() => onJumpToResult(hit.docId, hit.sectionRef)}
                  className="w-full text-left p-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors flex items-start justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      <span className="font-semibold text-blue-600 dark:text-blue-400">
                        {hit.sectionRef}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate max-w-[280px]">{hit.docTitle}</span>
                    </div>
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {highlightMatches(hit.heading, queryText)}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {highlightMatches(hit.snippet, queryText)}
                    </p>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
