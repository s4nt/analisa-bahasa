import { jsPDF } from 'jspdf';
import {
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import type { DocumentRecord } from '../types';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return 'Ukuran tidak diketahui';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateId(ms: number): string {
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

export function buildPdfBlob(record: DocumentRecord): Blob {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 16;
  const maxWidth = pageWidth - margin * 2;
  let y = 20;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - 16) {
      pdf.addPage();
      y = 18;
    }
  };

  const writeWrapped = (
    text: string,
    fontSize: number,
    style: 'normal' | 'bold' = 'normal',
    color: [number, number, number] = [15, 23, 42],
    lineStep = 5.4
  ) => {
    pdf.setFont('helvetica', style);
    pdf.setFontSize(fontSize);
    pdf.setTextColor(...color);
    const lines = pdf.splitTextToSize(text, maxWidth) as string[];
    for (const line of lines) {
      ensureSpace(lineStep + 2);
      pdf.text(line, margin, y);
      y += lineStep;
    }
  };

  // Document Title & Metadata
  writeWrapped(record.title, 17, 'bold', [15, 23, 42], 7);
  y += 1;
  const metaLine = `${record.fileName}  ·  ${record.fileType.toUpperCase()}  ·  ${formatBytes(record.fileSize)}  ·  ${formatDateId(record.updatedAtMs)}`;
  writeWrapped(metaLine, 9, 'normal', [100, 116, 139], 4.5);

  y += 3;
  pdf.setDrawColor(203, 213, 225);
  pdf.line(margin, y, pageWidth - margin, y);
  y += 7;

  // Executive Summary
  writeWrapped('Ringkasan Eksekutif', 12, 'bold', [30, 64, 175], 6);
  y += 1;
  writeWrapped(record.executiveSummary, 10, 'normal', [30, 41, 59], 5.2);
  y += 5;

  // Key Points
  if (record.keyPoints.length > 0) {
    ensureSpace(14);
    writeWrapped('Poin Utama', 12, 'bold', [30, 64, 175], 6);
    y += 1;
    record.keyPoints.forEach((pt, idx) => {
      writeWrapped(`${idx + 1}. ${pt}`, 10, 'normal', [30, 41, 59], 5.0);
      y += 1;
    });
    y += 4;
  }

  // Key Metrics
  if (record.metrics.length > 0) {
    ensureSpace(14);
    writeWrapped('Metrik & Fakta Terukur', 12, 'bold', [30, 64, 175], 6);
    y += 1;
    record.metrics.forEach((m) => {
      writeWrapped(`• ${m.label}: ${m.value} [${m.ref}]`, 9.5, 'normal', [30, 41, 59], 4.8);
    });
    y += 5;
  }

  // Extracted Tables
  if (record.tables.length > 0) {
    ensureSpace(16);
    writeWrapped('Tabel Data Terstruktur', 12, 'bold', [30, 64, 175], 6);
    y += 1;
    record.tables.forEach((tbl) => {
      ensureSpace(12);
      writeWrapped(`${tbl.title} [${tbl.ref}]`, 10, 'bold', [15, 23, 42], 5);
      if (tbl.headers.length > 0) {
        writeWrapped(tbl.headers.join('  |  '), 8.5, 'bold', [71, 85, 105], 4.4);
      }
      tbl.rows.forEach((row) => {
        writeWrapped(row.cells.join('  |  '), 8.5, 'normal', [51, 65, 85], 4.2);
      });
      y += 3;
    });
    y += 3;
  }

  // Indexed Sections
  if (record.sections.length > 0) {
    ensureSpace(14);
    writeWrapped('Rincian Bagian Dokumen', 12, 'bold', [30, 64, 175], 6);
    y += 1;
    record.sections.forEach((sec) => {
      ensureSpace(14);
      writeWrapped(`[${sec.ref}] ${sec.heading}`, 10.5, 'bold', [15, 23, 42], 5.2);
      if (sec.summary) {
        writeWrapped(sec.summary, 9.5, 'normal', [51, 65, 85], 4.8);
      }
      y += 2;
    });
  }

  return pdf.output('blob');
}

export async function buildWordBlob(record: DocumentRecord): Promise<Blob> {
  const children: Array<Paragraph | Table> = [];

  children.push(
    new Paragraph({
      text: record.title,
      heading: HeadingLevel.TITLE,
      spacing: { after: 120 },
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `${record.fileName}  ·  ${record.fileType.toUpperCase()}  ·  ${formatBytes(record.fileSize)}  ·  ${formatDateId(record.updatedAtMs)}`,
          size: 18,
          color: '64748B',
        }),
      ],
      spacing: { after: 280 },
    }),
    new Paragraph({
      text: 'Ringkasan Eksekutif',
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 120, after: 120 },
    })
  );

  for (const para of record.executiveSummary.split('\n').filter((p) => p.trim())) {
    children.push(
      new Paragraph({
        text: para.trim(),
        spacing: { after: 140 },
      })
    );
  }

  if (record.keyPoints.length > 0) {
    children.push(
      new Paragraph({
        text: 'Poin Utama',
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 200, after: 120 },
      })
    );
    for (const pt of record.keyPoints) {
      children.push(
        new Paragraph({
          text: pt,
          bullet: { level: 0 },
          spacing: { after: 80 },
        })
      );
    }
  }

  if (record.metrics.length > 0) {
    children.push(
      new Paragraph({
        text: 'Metrik & Fakta Terukur',
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 200, after: 120 },
      }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: ['Metrik / Fakta', 'Nilai', 'Rujukan'].map(
              (headerText) =>
                new TableCell({
                  shading: { fill: 'F1F5F9' },
                  borders: {
                    top: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
                    bottom: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
                    left: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
                    right: { style: BorderStyle.SINGLE, size: 1, color: 'CBD5E1' },
                  },
                  children: [
                    new Paragraph({
                      children: [new TextRun({ text: headerText, bold: true, size: 20 })],
                    }),
                  ],
                })
            ),
          }),
          ...record.metrics.map(
            (m) =>
              new TableRow({
                children: [m.label, m.value, m.ref].map(
                  (cellText) =>
                    new TableCell({
                      borders: {
                        top: { style: BorderStyle.SINGLE, size: 1, color: 'E2E8F0' },
                        bottom: { style: BorderStyle.SINGLE, size: 1, color: 'E2E8F0' },
                        left: { style: BorderStyle.SINGLE, size: 1, color: 'E2E8F0' },
                        right: { style: BorderStyle.SINGLE, size: 1, color: 'E2E8F0' },
                      },
                      children: [new Paragraph({ text: cellText })],
                    })
                ),
              })
          ),
        ],
      })
    );
  }

  if (record.tables.length > 0) {
    children.push(
      new Paragraph({
        text: 'Tabel Data Terstruktur',
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 240, after: 120 },
      })
    );
    for (const tbl of record.tables) {
      children.push(
        new Paragraph({
          text: `${tbl.title} (${tbl.ref})`,
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 140, after: 80 },
        })
      );
      const tableRows: TableRow[] = [];
      if (tbl.headers.length > 0) {
        tableRows.push(
          new TableRow({
            children: tbl.headers.map(
              (h) =>
                new TableCell({
                  shading: { fill: 'F1F5F9' },
                  children: [new Paragraph({ children: [new TextRun({ text: h, bold: true })] })],
                })
            ),
          })
        );
      }
      for (const r of tbl.rows) {
        if (r.cells.length === 0) continue;
        tableRows.push(
          new TableRow({
            children: r.cells.map(
              (c) =>
                new TableCell({
                  children: [new Paragraph({ text: c })],
                })
            ),
          })
        );
      }
      if (tableRows.length > 0) {
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: tableRows,
          })
        );
      }
    }
  }

  if (record.sections.length > 0) {
    children.push(
      new Paragraph({
        text: 'Rincian Bagian Dokumen',
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 240, after: 120 },
      })
    );
    for (const sec of record.sections) {
      children.push(
        new Paragraph({
          text: `[${sec.ref}] ${sec.heading}`,
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 140, after: 60 },
        }),
        new Paragraph({
          text: sec.summary || sec.content,
          spacing: { after: 100 },
        })
      );
    }
  }

  const doc = new Document({
    sections: [{ children }],
  });
  return Packer.toBlob(doc);
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function uploadReportToGoogleDrive(
  blob: Blob,
  filename: string,
  mimeType: string,
  accessToken: string
): Promise<{ id: string; name: string; webViewLink?: string }> {
  const metadata = {
    name: filename,
    mimeType,
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', blob, filename);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: form,
    }
  );

  if (!res.ok) {
    if (res.status === 401) {
      throw new Error('AUTH_EXPIRED');
    }
    const text = await res.text();
    throw new Error(`Gagal menyimpan ke Google Drive (${res.status}): ${text.slice(0, 150)}`);
  }

  return (await res.json()) as { id: string; name: string; webViewLink?: string };
}
