import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import JSZip from 'jszip';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  DocumentAnalysisPayload,
  DocumentSection,
  DocumentTable,
  SupportedFileType,
} from './src/types.ts';

const PORT = Number(process.env.PORT) || 3000;
const INLINE_LIMIT_BYTES = 15 * 1024 * 1024; // 15 MB inlineData threshold; larger files use Gemini Files API
const MAX_UPLOAD_BYTES = 30 * 1024 * 1024; // 30 MB direct upload limit (fits Cloud Run 32 MB request cap)
const MAX_DRIVE_BYTES = 50 * 1024 * 1024; // 50 MB limit when fetched server-side from Google Drive

let cachedAi: GoogleGenAI | null = null;
function getAi(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY belum dikonfigurasi pada server.');
  }
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAi;
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = /503|UNAVAILABLE|429|RESOURCE_EXHAUSTED|high demand|temporarily/i.test(msg);
      if (!isTransient || attempt >= maxRetries) {
        throw err;
      }
      const delayMs = 1200 * Math.pow(2, attempt);
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

function formatGeminiError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (/503|UNAVAILABLE|high demand/i.test(raw)) {
    return 'Layanan AI sedang mengalami lonjakan permintaan sementara. Silakan coba beberapa saat lagi.';
  }
  if (/429|RESOURCE_EXHAUSTED/i.test(raw)) {
    return 'Batas kuota permintaan AI tercapai sementara. Periksa pengaturan kunci API di Settings > Secrets atau coba lagi nanti.';
  }
  if (/403|PERMISSION_DENIED|API_KEY_INVALID/i.test(raw)) {
    return 'Kunci API Gemini tidak valid atau belum memiliki izin. Periksa kunci API di panel Settings > Secrets.';
  }
  return raw || fallback;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
});

const ALLOWED_MIME_MAP: Record<string, { fileType: SupportedFileType; mimeType: string }> = {
  'application/pdf': { fileType: 'pdf', mimeType: 'application/pdf' },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
    fileType: 'docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
    fileType: 'xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': {
    fileType: 'pptx',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  },
};

const EXTENSION_MIME_MAP: Record<string, { fileType: SupportedFileType; mimeType: string }> = {
  '.pdf': { fileType: 'pdf', mimeType: 'application/pdf' },
  '.docx': {
    fileType: 'docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  '.xlsx': {
    fileType: 'xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
  '.pptx': {
    fileType: 'pptx',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  },
};

function resolveFileTypeAndMime(fileName: string, rawMime: string): { fileType: SupportedFileType; mimeType: string } | null {
  const ext = path.extname(fileName || '').toLowerCase();
  if (EXTENSION_MIME_MAP[ext]) {
    return EXTENSION_MIME_MAP[ext];
  }
  const normalizedMime = (rawMime || '').split(';')[0].trim().toLowerCase();
  if (ALLOWED_MIME_MAP[normalizedMime]) {
    return ALLOWED_MIME_MAP[normalizedMime];
  }
  return null;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function stripXmlTags(xml: string): string {
  return decodeXmlEntities(
    xml
      .replace(/<\/(w:p|a:p|row|tr)>/g, '\n')
      .replace(/<\/(w:tc|a:t|c)>/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

/**
 * Fallback OOXML text extractor used ONLY if the upstream Gemini endpoint rejects
 * binary Office MIME types (.docx / .xlsx / .pptx). Primary path always passes the
 * original file with its standard MIME type via inlineData or Files API.
 */
async function extractOfficeFallbackText(buffer: Buffer, fileType: SupportedFileType): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const parts: string[] = [];

  if (fileType === 'docx') {
    const docXml = await zip.file('word/document.xml')?.async('string');
    if (docXml) {
      parts.push(`[Dokumen Word]\n${stripXmlTags(docXml)}`);
    }
    const headerFiles = Object.keys(zip.files).filter((k) => /^word\/header\d+\.xml$/.test(k));
    for (const h of headerFiles) {
      const xml = await zip.file(h)?.async('string');
      if (xml) parts.push(`[Header]\n${stripXmlTags(xml)}`);
    }
  } else if (fileType === 'pptx') {
    const slideFiles = Object.keys(zip.files)
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
      .sort((a, b) => {
        const na = Number(a.match(/slide(\d+)\.xml/)?.[1] || 0);
        const nb = Number(b.match(/slide(\d+)\.xml/)?.[1] || 0);
        return na - nb;
      });
    for (const s of slideFiles) {
      const slideNum = s.match(/slide(\d+)\.xml/)?.[1] || '?';
      const xml = await zip.file(s)?.async('string');
      if (xml) {
        parts.push(`[Slide ${slideNum}]\n${stripXmlTags(xml)}`);
      }
    }
    const noteFiles = Object.keys(zip.files).filter((k) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(k));
    for (const n of noteFiles) {
      const noteNum = n.match(/notesSlide(\d+)\.xml/)?.[1] || '?';
      const xml = await zip.file(n)?.async('string');
      if (xml) {
        parts.push(`[Catatan Pembicara Slide ${noteNum}]\n${stripXmlTags(xml)}`);
      }
    }
  } else if (fileType === 'xlsx') {
    const sharedStringsXml = await zip.file('xl/sharedStrings.xml')?.async('string');
    const sharedStrings: string[] = [];
    if (sharedStringsXml) {
      const siMatches = sharedStringsXml.match(/<si[\s\S]*?<\/si>/g) || [];
      for (const si of siMatches) {
        sharedStrings.push(stripXmlTags(si));
      }
    }

    const workbookXml = await zip.file('xl/workbook.xml')?.async('string');
    const sheetNames: string[] = [];
    if (workbookXml) {
      const nameMatches = workbookXml.matchAll(/<sheet[^>]*name="([^"]+)"/g);
      for (const m of nameMatches) {
        sheetNames.push(decodeXmlEntities(m[1]));
      }
    }

    const sheetFiles = Object.keys(zip.files)
      .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
      .sort((a, b) => {
        const na = Number(a.match(/sheet(\d+)\.xml/)?.[1] || 0);
        const nb = Number(b.match(/sheet(\d+)\.xml/)?.[1] || 0);
        return na - nb;
      });

    for (let idx = 0; idx < sheetFiles.length; idx++) {
      const sheetFile = sheetFiles[idx];
      const sheetName = sheetNames[idx] || `Sheet ${idx + 1}`;
      const xml = await zip.file(sheetFile)?.async('string');
      if (!xml) continue;

      const rows: string[] = [];
      const rowMatches = xml.match(/<row[\s\S]*?<\/row>/g) || [];
      for (const rowXml of rowMatches.slice(0, 400)) {
        const cells: string[] = [];
        const cellMatches = rowXml.matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g);
        for (const cm of cellMatches) {
          const attrs = cm[1] || '';
          const body = cm[2] || '';
          const isShared = /\bt="s"/.test(attrs);
          const isInlineStr = /\bt="inlineStr"/.test(attrs);
          const valMatch = body.match(/<v>([\s\S]*?)<\/v>/);
          if (isInlineStr) {
            cells.push(stripXmlTags(body));
          } else if (valMatch) {
            const rawVal = valMatch[1].trim();
            if (isShared) {
              const strIdx = Number(rawVal);
              cells.push(sharedStrings[strIdx] ?? rawVal);
            } else {
              cells.push(rawVal);
            }
          }
        }
        if (cells.some((c) => c.length > 0)) {
          rows.push(cells.join(' | '));
        }
      }
      parts.push(`[Sheet: ${sheetName}]\n${rows.join('\n')}`);
    }
  }

  return parts.join('\n\n').slice(0, 180000);
}

const ANALYSIS_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: {
      type: Type.STRING,
      description: 'Judul dokumen yang jelas, ringkas, dan akurat sesuai isi dokumen (maks 180 karakter).',
    },
    executiveSummary: {
      type: Type.STRING,
      description:
        'Ringkasan eksekutif yang membumi, akurat, terstruktur rapi dalam Bahasa Indonesia (atau bahasa utama dokumen jika diminta), dengan rujukan halaman/slide/sheet/bagian secara eksplisit.',
    },
    keyPoints: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Daftar 5 hingga 12 poin utama atau temuan penting yang langsung berakar dari isi dokumen beserta rujukan bagian.',
    },
    topics: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Daftar 4 hingga 10 topik atau kata kunci utama dari dokumen.',
    },
    metrics: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING, description: 'Nama metrik, angka penting, tanggal, atau fakta kunci.' },
          value: { type: Type.STRING, description: 'Nilai eksak sesuai dokumen beserta satuan.' },
          ref: { type: Type.STRING, description: 'Rujukan lokasi (mis. Hal. 2, Slide 4, Sheet Penjualan).' },
        },
        required: ['label', 'value', 'ref'],
      },
      description: 'Daftar fakta terukur, angka keuangan, tenggat waktu, atau KPI yang muncul dalam dokumen.',
    },
    tables: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          ref: { type: Type.STRING },
          headers: { type: Type.ARRAY, items: { type: Type.STRING } },
          rows: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                cells: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['cells'],
            },
          },
        },
        required: ['title', 'ref', 'headers', 'rows'],
      },
      description: 'Data tabel penting yang diekstrak dari dokumen (maksimal 6 tabel, masing-masing maksimal 25 baris).',
    },
    sections: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          ref: { type: Type.STRING, description: 'Label lokasi singkat (mis. Hal. 1-2, Slide 3, Sheet Ringkasan).' },
          heading: { type: Type.STRING, description: 'Judul bab, slide, atau sheet.' },
          summary: { type: Type.STRING, description: 'Ringkasan 1-2 kalimat untuk bagian ini.' },
          content: {
            type: Type.STRING,
            description: 'Kutipan fakta, poin detail, dan isi terindeks dari bagian ini untuk pencarian pintar.',
          },
        },
        required: ['id', 'ref', 'heading', 'summary', 'content'],
      },
      description: 'Pemecahan bagian dokumen yang terindeks (maksimal 25 bagian) agar pencarian pintar dan sitasi akurat.',
    },
  },
  required: ['title', 'executiveSummary', 'keyPoints', 'topics', 'metrics', 'tables', 'sections'],
};

function sanitizeAnalysisPayload(raw: Partial<DocumentAnalysisPayload>, fallbackName: string): DocumentAnalysisPayload {
  const safeString = (val: unknown, max: number, fallback = ''): string => {
    if (typeof val !== 'string') return fallback;
    return val.trim().slice(0, max);
  };

  const keyPoints = Array.isArray(raw.keyPoints)
    ? raw.keyPoints.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 25).map((s) => s.trim().slice(0, 900))
    : [];

  const topics = Array.isArray(raw.topics)
    ? raw.topics.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 15).map((s) => s.trim().slice(0, 80))
    : [];

  const metrics = Array.isArray(raw.metrics)
    ? raw.metrics
        .filter((m) => m && typeof m.label === 'string' && typeof m.value === 'string')
        .slice(0, 20)
        .map((m) => ({
          label: safeString(m.label, 140),
          value: safeString(m.value, 180),
          ref: safeString(m.ref, 80, 'Dokumen'),
        }))
    : [];

  const tables: DocumentTable[] = Array.isArray(raw.tables)
    ? raw.tables
        .filter((t) => t && typeof t.title === 'string' && Array.isArray(t.headers) && Array.isArray(t.rows))
        .slice(0, 8)
        .map((t) => ({
          title: safeString(t.title, 180),
          ref: safeString(t.ref, 80, 'Dokumen'),
          headers: t.headers.slice(0, 12).map((h) => safeString(String(h ?? ''), 120)),
          rows: t.rows.slice(0, 30).map((r) => ({
            cells: Array.isArray(r?.cells) ? r.cells.slice(0, 12).map((c) => safeString(String(c ?? ''), 240)) : [],
          })),
        }))
    : [];

  const sections: DocumentSection[] = Array.isArray(raw.sections)
    ? raw.sections
        .filter((s) => s && typeof s.heading === 'string')
        .slice(0, 30)
        .map((s, idx) => ({
          id: safeString(s.id, 40) || `sec_${idx + 1}`,
          ref: safeString(s.ref, 80) || `Bagian ${idx + 1}`,
          heading: safeString(s.heading, 200) || `Bagian ${idx + 1}`,
          summary: safeString(s.summary, 800),
          content: safeString(s.content, 3500),
        }))
    : [];

  return {
    title: safeString(raw.title, 240, fallbackName.replace(/\.[^.]+$/, '') || 'Dokumen Tanpa Judul'),
    executiveSummary:
      safeString(raw.executiveSummary, 12000) ||
      'Ringkasan berhasil dibuat berdasarkan dokumen yang diunggah.',
    keyPoints,
    topics,
    metrics,
    tables,
    sections,
  };
}

async function analyzeBufferWithGemini(
  buffer: Buffer,
  fileName: string,
  fileType: SupportedFileType,
  mimeType: string
): Promise<DocumentAnalysisPayload> {
  const systemInstruction =
    'Anda adalah analis dokumen profesional yang sangat teliti dan membumi (strictly grounded). ' +
    'Semua ringkasan, poin penting, metrik, tabel, dan bagian harus 100% berdasar pada isi dokumen yang diberikan—jangan pernah mengarang angka, nama, atau fakta di luar dokumen. ' +
    'Sertakan rujukan lokasi yang jelas seperti "Hal. 3", "Slide 5", "Sheet: Keuangan", atau "Bagian 2". ' +
    'Gunakan Bahasa Indonesia yang jelas, ringkas, profesional, dan mudah dipahami.';

  const promptText =
    `Analisis dokumen "${fileName}" (format: ${fileType.toUpperCase()}) secara menyeluruh. ` +
    'Hasilkan ringkasan eksekutif yang padat dan akurat, poin-poin utama, topik kunci, metrik/angka penting, tabel data yang relevan, dan pemecahan bagian terindeks agar pengguna dapat melakukan pencarian pintar dan tanya jawab dengan sitasi tepat.';

  let uploadedFileName: string | null = null;

  const ai = getAi();
  const invokeModel = async (parts: Array<{ inlineData?: { mimeType: string; data: string }; fileData?: { fileUri: string; mimeType: string }; text?: string }>) => {
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: ANALYSIS_RESPONSE_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        },
      })
    );
    const text = (response.text ?? '{}').trim();
    const parsed = JSON.parse(text) as Partial<DocumentAnalysisPayload>;
    return sanitizeAnalysisPayload(parsed, fileName);
  };

  try {
    if (buffer.length <= INLINE_LIMIT_BYTES) {
      try {
        return await invokeModel([
          {
            inlineData: {
              mimeType,
              data: buffer.toString('base64'),
            },
          },
          { text: promptText },
        ]);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        if (fileType !== 'pdf' && /mime|unsupported|invalid argument|400/i.test(message)) {
          const extractedText = await extractOfficeFallbackText(buffer, fileType);
          if (extractedText.trim().length > 0) {
            return await invokeModel([
              {
                text: `${promptText}\n\nBerikut konten terstruktur yang diekstrak dari dokumen ${fileType.toUpperCase()}:\n\n${extractedText}`,
              },
            ]);
          }
        }
        throw err;
      }
    } else {
      try {
        const uploaded = await ai.files.upload({
          file: new Blob([new Uint8Array(buffer)], { type: mimeType }),
          config: { mimeType, displayName: fileName.slice(0, 120) },
        });
        uploadedFileName = uploaded.name ?? null;
        if (!uploaded.uri) {
          throw new Error('Gagal mengunggah berkas besar ke layanan analisis.');
        }
        return await invokeModel([
          {
            fileData: {
              fileUri: uploaded.uri,
              mimeType,
            },
          },
          { text: promptText },
        ]);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        if (fileType !== 'pdf' && /mime|unsupported|invalid argument|400/i.test(message)) {
          const extractedText = await extractOfficeFallbackText(buffer, fileType);
          if (extractedText.trim().length > 0) {
            return await invokeModel([
              {
                text: `${promptText}\n\nBerikut konten terstruktur yang diekstrak dari dokumen ${fileType.toUpperCase()}:\n\n${extractedText}`,
              },
            ]);
          }
        }
        throw err;
      }
    }
  } finally {
    if (uploadedFileName) {
      ai.files.delete({ name: uploadedFileName }).catch(() => {});
    }
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '6mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'naskah-api' });
  });

  // Analyze uploaded local file (.pdf, .docx, .xlsx, .pptx)
  app.post('/api/analyze', upload.single('file'), async (req: Request, res: Response) => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Berkas dokumen belum dipilih.' });
        return;
      }
      const resolved = resolveFileTypeAndMime(file.originalname, file.mimetype);
      if (!resolved) {
        res.status(400).json({
          error: 'Format berkas tidak didukung. Gunakan PDF (.pdf), Word (.docx), Excel (.xlsx), atau PowerPoint (.pptx).',
        });
        return;
      }

      const analysis = await analyzeBufferWithGemini(
        file.buffer,
        file.originalname,
        resolved.fileType,
        resolved.mimeType
      );

      res.json({
        fileName: file.originalname,
        fileType: resolved.fileType,
        mimeType: resolved.mimeType,
        fileSize: file.size,
        analysis,
      });
    } catch (err: unknown) {
      console.error('Error in /api/analyze:', err);
      res.status(500).json({ error: formatGeminiError(err, 'Terjadi kesalahan saat menganalisis dokumen.') });
    }
  });

  // Analyze a file fetched directly from Google Drive using client OAuth Bearer token
  app.post('/api/drive/analyze', async (req: Request, res: Response) => {
    try {
      const authHeader = req.headers.authorization || '';
      if (!authHeader.startsWith('Bearer ') || authHeader.length < 20) {
        res.status(401).json({ error: 'Token akses Google Drive tidak tersedia. Silakan masuk ulang.' });
        return;
      }
      const accessToken = authHeader.slice(7).trim();
      const { fileId } = req.body as { fileId?: string };

      if (typeof fileId !== 'string' || !/^[a-zA-Z0-9_\-]{5,160}$/.test(fileId)) {
        res.status(400).json({ error: 'ID berkas Google Drive tidak valid.' });
        return;
      }

      const metaRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (!metaRes.ok) {
        const errText = await metaRes.text();
        res.status(metaRes.status).json({ error: `Gagal membaca metadata Google Drive: ${errText.slice(0, 200)}` });
        return;
      }
      const meta = (await metaRes.json()) as { id: string; name: string; mimeType: string; size?: string };

      let targetMime = meta.mimeType;
      let targetFileType: SupportedFileType | null = null;
      let targetName = meta.name;
      let downloadUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;

      if (meta.mimeType === 'application/vnd.google-apps.document') {
        targetMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
        targetFileType = 'docx';
        targetName = targetName.endsWith('.docx') ? targetName : `${targetName}.docx`;
        downloadUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=${encodeURIComponent(targetMime)}`;
      } else if (meta.mimeType === 'application/vnd.google-apps.spreadsheet') {
        targetMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        targetFileType = 'xlsx';
        targetName = targetName.endsWith('.xlsx') ? targetName : `${targetName}.xlsx`;
        downloadUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=${encodeURIComponent(targetMime)}`;
      } else if (meta.mimeType === 'application/vnd.google-apps.presentation') {
        targetMime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
        targetFileType = 'pptx';
        targetName = targetName.endsWith('.pptx') ? targetName : `${targetName}.pptx`;
        downloadUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?mimeType=${encodeURIComponent(targetMime)}`;
      } else {
        const resolved = resolveFileTypeAndMime(meta.name, meta.mimeType);
        if (!resolved) {
          res.status(400).json({
            error: 'Berkas Google Drive ini bukan format PDF, Word, Excel, atau Presentasi yang didukung.',
          });
          return;
        }
        targetMime = resolved.mimeType;
        targetFileType = resolved.fileType;
      }

      const fileRes = await fetch(downloadUrl, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!fileRes.ok) {
        const errText = await fileRes.text();
        res.status(fileRes.status).json({ error: `Gagal mengunduh berkas dari Google Drive: ${errText.slice(0, 200)}` });
        return;
      }

      const arrayBuf = await fileRes.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      if (buffer.length > MAX_DRIVE_BYTES) {
        res.status(400).json({ error: 'Ukuran berkas Google Drive melebihi batas maksimum 50 MB.' });
        return;
      }

      const analysis = await analyzeBufferWithGemini(buffer, targetName, targetFileType, targetMime);

      res.json({
        fileName: targetName,
        fileType: targetFileType,
        mimeType: targetMime,
        fileSize: buffer.length,
        driveFileId: meta.id,
        analysis,
      });
    } catch (err: unknown) {
      console.error('Error in /api/drive/analyze:', err);
      res.status(500).json({ error: formatGeminiError(err, 'Gagal menganalisis dokumen dari Google Drive.') });
    }
  });

  // Grounded Q&A against the analyzed document context
  app.post('/api/ask', async (req: Request, res: Response) => {
    try {
      const { question, documentContext, history } = req.body as {
        question?: string;
        documentContext?: {
          title?: string;
          fileName?: string;
          executiveSummary?: string;
          keyPoints?: string[];
          metrics?: Array<{ label: string; value: string; ref: string }>;
          tables?: DocumentTable[];
          sections?: DocumentSection[];
        };
        history?: Array<{ role: string; content: string }>;
      };

      if (typeof question !== 'string' || question.trim().length === 0 || question.length > 2000) {
        res.status(400).json({ error: 'Pertanyaan harus diisi (maksimal 2000 karakter).' });
        return;
      }
      if (!documentContext || typeof documentContext.executiveSummary !== 'string') {
        res.status(400).json({ error: 'Konteks dokumen tidak ditemukan.' });
        return;
      }

      const formattedContext = [
        `Judul: ${documentContext.title || documentContext.fileName || 'Dokumen'}`,
        `Ringkasan Eksekutif:\n${documentContext.executiveSummary}`,
        documentContext.keyPoints?.length
          ? `Poin Utama:\n${documentContext.keyPoints.map((p, i) => `${i + 1}. ${p}`).join('\n')}`
          : '',
        documentContext.metrics?.length
          ? `Metrik & Fakta:\n${documentContext.metrics.map((m) => `- ${m.label}: ${m.value} [${m.ref}]`).join('\n')}`
          : '',
        documentContext.tables?.length
          ? `Tabel:\n${documentContext.tables
              .map(
                (t) =>
                  `Tabel "${t.title}" [${t.ref}]\n${t.headers.join(' | ')}\n${t.rows
                    .map((r) => r.cells.join(' | '))
                    .join('\n')}`
              )
              .join('\n\n')}`
          : '',
        documentContext.sections?.length
          ? `Bagian Terindeks:\n${documentContext.sections
              .map((s) => `[${s.ref}] ${s.heading}\nRingkasan: ${s.summary}\nIsi: ${s.content}`)
              .join('\n\n')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n---\n\n');

      const recentHistory = Array.isArray(history)
        ? history
            .slice(-6)
            .map((h) => `${h.role === 'user' ? 'Pengguna' : 'Asisten'}: ${String(h.content || '').slice(0, 1200)}`)
            .join('\n')
        : '';

      const ai = getAi();
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents:
            `Konteks Dokumen:\n${formattedContext}\n\n` +
            (recentHistory ? `Riwayat Percakapan:\n${recentHistory}\n\n` : '') +
            `Pertanyaan Pengguna: ${question.trim()}`,
          config: {
            systemInstruction:
              'Anda adalah asisten analisis dokumen yang 100% membumi pada konteks dokumen yang diberikan. ' +
              'Jawab pertanyaan pengguna dalam Bahasa Indonesia secara akurat, padat, dan jelas. ' +
              'Sertakan rujukan bagian yang relevan di array citations (mis. "Hal. 3", "Slide 2", "Sheet: Keuangan"). ' +
              'Jika informasi yang ditanyakan tidak terdapat dalam dokumen, katakan secara jujur bahwa informasi tersebut tidak tercantum di dalam dokumen.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                answer: {
                  type: Type.STRING,
                  description: 'Jawaban akurat yang sepenuhnya berdasar pada isi dokumen.',
                },
                citations: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: 'Daftar rujukan lokasi sumber jawaban (maksimal 6 item).',
                },
              },
              required: ['answer', 'citations'],
            },
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        answer?: string;
        citations?: string[];
      };

      res.json({
        answer: typeof parsed.answer === 'string' ? parsed.answer.trim() : 'Maaf, tidak dapat memproses jawaban.',
        citations: Array.isArray(parsed.citations)
          ? parsed.citations.filter((c): c is string => typeof c === 'string').slice(0, 6)
          : [],
      });
    } catch (err: unknown) {
      console.error('Error in /api/ask:', err);
      res.status(500).json({ error: formatGeminiError(err, 'Gagal menjawab pertanyaan dokumen.') });
    }
  });

  // AI Semantic Smart Search across one or multiple saved documents
  app.post('/api/search', async (req: Request, res: Response) => {
    try {
      const { query: searchQuery, documents } = req.body as {
        query?: string;
        documents?: Array<{
          docId: string;
          title: string;
          fileType: SupportedFileType;
          executiveSummary: string;
          sections: DocumentSection[];
        }>;
      };

      if (typeof searchQuery !== 'string' || searchQuery.trim().length < 2 || searchQuery.length > 300) {
        res.status(400).json({ error: 'Kata kunci pencarian harus diisi (2-300 karakter).' });
        return;
      }
      if (!Array.isArray(documents) || documents.length === 0) {
        res.json({ results: [] });
        return;
      }

      const corpus = documents
        .slice(0, 20)
        .map((d) => {
          const secs = (d.sections || [])
            .slice(0, 25)
            .map((s) => `  - [${s.ref}] ${s.heading}: ${s.summary} | ${s.content.slice(0, 400)}`)
            .join('\n');
          return `DOC_ID: ${d.docId} | JUDUL: ${d.title} | FORMAT: ${d.fileType}\nRINGKASAN: ${d.executiveSummary.slice(0, 500)}\nBAGIAN:\n${secs}`;
        })
        .join('\n\n===\n\n');

      const ai = getAi();
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Kueri Pencarian Pintar: "${searchQuery.trim()}"\n\nKorpus Dokumen:\n${corpus}`,
          config: {
            systemInstruction:
              'Anda adalah mesin pencari semantik pintar untuk dokumen. Temukan bagian dokumen yang paling relevan dengan maksud/kueri pengguna (termasuk sinonim, istilah bisnis, dan konsep terkait). ' +
              'Kembalikan maksimal 8 hasil terbaik yang benar-benar ada di dalam korpus.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                results: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      docId: { type: Type.STRING },
                      docTitle: { type: Type.STRING },
                      fileType: { type: Type.STRING },
                      sectionRef: { type: Type.STRING },
                      heading: { type: Type.STRING },
                      excerpt: { type: Type.STRING, description: 'Kutipan ringkas relevan dari dokumen.' },
                      relevanceReason: { type: Type.STRING, description: 'Alasan singkat kecocokan semantik.' },
                      score: { type: Type.INTEGER, description: 'Skor relevansi 1-100.' },
                    },
                    required: ['docId', 'docTitle', 'fileType', 'sectionRef', 'heading', 'excerpt', 'relevanceReason', 'score'],
                  },
                },
              },
              required: ['results'],
            },
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        })
      );

      const parsed = JSON.parse((response.text ?? '{"results":[]}').trim()) as {
        results?: unknown[];
      };

      res.json({
        results: Array.isArray(parsed.results) ? parsed.results.slice(0, 8) : [],
      });
    } catch (err: unknown) {
      console.error('Error in /api/search:', err);
      res.status(500).json({ error: formatGeminiError(err, 'Gagal menjalankan pencarian pintar.') });
    }
  });

  // Ensure unmatched /api/* routes always return JSON instead of HTML
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  // Express JSON error handler (catches MulterError, PayloadTooLargeError, etc.)
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const errObj = err as { code?: string; status?: number; type?: string; message?: string };
    if (errObj?.code === 'LIMIT_FILE_SIZE' || errObj?.type === 'entity.too.large') {
      res.status(413).json({
        error: 'Ukuran berkas atau payload melebihi batas maksimum (30 MB untuk unggahan langsung).',
      });
      return;
    }
    if (req.path.startsWith('/api')) {
      const status = typeof errObj?.status === 'number' && errObj.status >= 400 ? errObj.status : 500;
      res.status(status).json({
        error: errObj?.message || 'Terjadi kesalahan pada server API.',
      });
      return;
    }
    next(err);
  });

  const distDir = path.resolve(process.cwd(), 'dist');
  let viteMounted = false;

  if (process.env.NODE_ENV !== 'production') {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
      viteMounted = true;
    } catch (viteErr) {
      if (!fs.existsSync(distDir)) {
        throw viteErr;
      }
    }
  }

  if (!viteMounted && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
