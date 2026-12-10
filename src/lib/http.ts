export async function parseJsonResponse<T>(res: Response): Promise<T> {
  const rawText = await res.text();
  const trimmed = rawText.trim();
  let endpoint = '';
  try {
    endpoint = res.url ? new URL(res.url).pathname : '';
  } catch {
    endpoint = '';
  }
  const targetLabel = endpoint ? ` (${endpoint})` : '';

  if (!trimmed) {
    if (!res.ok) {
      throw new Error(
        `Permintaan ke layanan${targetLabel} gagal dengan status HTTP ${res.status}. Muat ulang halaman dan coba lagi.`
      );
    }
    return {} as T;
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    if (res.status === 413) {
      throw new Error('Ukuran dokumen terlalu besar untuk dikirim langsung (maksimal 30 MB).');
    }
    if (trimmed.startsWith('<')) {
      throw new Error(
        `Layanan${targetLabel} mengembalikan halaman HTML (HTTP ${res.status}) alih-alih JSON. Muat ulang halaman lalu coba kembali.`
      );
    }
    throw new Error(`Respons server${targetLabel} tidak valid (HTTP ${res.status}).`);
  }
}
