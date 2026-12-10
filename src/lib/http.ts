export async function parseJsonResponse<T>(res: Response): Promise<T> {
  const rawText = await res.text();
  const trimmed = rawText.trim();

  if (!trimmed) {
    if (!res.ok) {
      throw new Error(`Permintaan gagal dengan status HTTP ${res.status}.`);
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
        `Server mengembalikan halaman HTML (HTTP ${res.status}) alih-alih respons data. Muat ulang halaman lalu coba kembali.`
      );
    }
    throw new Error(`Respons server tidak valid (HTTP ${res.status}).`);
  }
}
