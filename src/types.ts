export type SupportedFileType = 'pdf' | 'docx' | 'xlsx' | 'pptx';

export type ThemePreference = 'auto' | 'light' | 'dark';

export type DocumentSource = 'upload' | 'google_drive';

export interface DocumentMetric {
  label: string;
  value: string;
  ref: string;
}

export interface DocumentTableRow {
  cells: string[];
}

export interface DocumentTable {
  title: string;
  ref: string;
  headers: string[];
  rows: DocumentTableRow[];
}

export interface DocumentSection {
  id: string;
  ref: string;
  heading: string;
  summary: string;
  content: string;
}

export interface DocumentAnalysisPayload {
  title: string;
  executiveSummary: string;
  keyPoints: string[];
  topics: string[];
  metrics: DocumentMetric[];
  tables: DocumentTable[];
  sections: DocumentSection[];
}

export interface DocumentRecord extends DocumentAnalysisPayload {
  docId: string;
  ownerId: string;
  fileName: string;
  fileType: SupportedFileType;
  mimeType: string;
  fileSize: number;
  source: DocumentSource;
  driveFileId: string;
  starred: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface DocumentMessage {
  messageId: string;
  ownerId: string;
  docId: string;
  role: 'user' | 'assistant';
  content: string;
  citations: string[];
  createdAtMs: number;
}

export interface SmartSearchHit {
  docId: string;
  docTitle: string;
  fileType: SupportedFileType;
  sectionRef: string;
  heading: string;
  excerpt: string;
  relevanceReason: string;
  score: number;
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  modifiedTime: string;
  webViewLink?: string;
  resolvedType: SupportedFileType;
  isGoogleWorkspaceDoc: boolean;
}
