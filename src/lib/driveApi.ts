import type { DriveFileItem, SupportedFileType } from '../types';

const DRIVE_MIME_TO_TYPE: Record<string, { type: SupportedFileType; isWorkspace: boolean }> = {
  'application/pdf': { type: 'pdf', isWorkspace: false },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
    type: 'docx',
    isWorkspace: false,
  },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
    type: 'xlsx',
    isWorkspace: false,
  },
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': {
    type: 'pptx',
    isWorkspace: false,
  },
  'application/vnd.google-apps.document': { type: 'docx', isWorkspace: true },
  'application/vnd.google-apps.spreadsheet': { type: 'xlsx', isWorkspace: true },
  'application/vnd.google-apps.presentation': { type: 'pptx', isWorkspace: true },
};

export async function listDriveDocuments(
  accessToken: string,
  searchTerm = ''
): Promise<DriveFileItem[]> {
  const supportedMimes = Object.keys(DRIVE_MIME_TO_TYPE)
    .map((m) => `mimeType='${m}'`)
    .join(' or ');

  let q = `trashed=false and (${supportedMimes})`;
  const cleanSearch = searchTerm.trim().replace(/'/g, "\\'");
  if (cleanSearch.length > 0) {
    q += ` and name contains '${cleanSearch}'`;
  }

  const params = new URLSearchParams({
    q,
    orderBy: 'modifiedTime desc',
    pageSize: '30',
    fields: 'files(id,name,mimeType,size,modifiedTime,webViewLink)',
  });

  const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!res.ok) {
    if (res.status === 401) {
      throw new Error('AUTH_EXPIRED');
    }
    const text = await res.text();
    throw new Error(`Gagal memuat berkas Google Drive (${res.status}): ${text.slice(0, 150)}`);
  }

  const data = (await res.json()) as {
    files?: Array<{
      id: string;
      name: string;
      mimeType: string;
      size?: string;
      modifiedTime?: string;
      webViewLink?: string;
    }>;
  };

  return (data.files || [])
    .filter((f) => DRIVE_MIME_TO_TYPE[f.mimeType])
    .map((f) => {
      const mapping = DRIVE_MIME_TO_TYPE[f.mimeType];
      return {
        id: f.id,
        name: f.name,
        mimeType: f.mimeType,
        sizeBytes: Number(f.size || 0),
        modifiedTime: f.modifiedTime || '',
        webViewLink: f.webViewLink,
        resolvedType: mapping.type,
        isGoogleWorkspaceDoc: mapping.isWorkspace,
      };
    });
}
