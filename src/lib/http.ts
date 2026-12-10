export async function parseJsonResponse<T>(res: Response): Promise<T> {
  const rawText = await res.text();
  const trimmed = rawText.trim();
  let endpoint = '';
  let origin = '';
  try {
    if (res.url) {
      const parsedUrl = new URL(res.url);
      endpoint = parsedUrl.pathname;
      origin = parsedUrl.host;
    }
  } catch {
    endpoint = '';
  }
  const targetLabel = endpoint ? ` (${endpoint})` : '';

  if (!trimmed) {
    if (!res.ok) {
      if (res.status === 404 && endpoint.startsWith('/api/')) {
        const poweredBy = res.headers.get('x-powered-by') || '';
        const serverHdr = res.headers.get('server') || '';
        let backendAlive = false;
        try {
          const healthRes = await fetch('/api/health', { method: 'GET', cache: 'no-store' });
          if (healthRes.ok) {
            const healthJson = (await healthRes.json().catch(() => null)) as { service?: string } | null;
            backendAlive = healthJson?.service === 'naskah-api';
          }
        } catch {
          backendAlive = false;
        }

        if (!backendAlive) {
          throw new Error(
            `Layanan backend API belum aktif pada ${origin || 'server ini'} (HTTP 404 pada ${endpoint}${serverHdr ? `, server: ${serverHdr}` : ''}${poweredBy ? `, via: ${poweredBy}` : ''}). Pastikan aplikasi dijalankan melalui server backend (node server.ts) atau lakukan deploy ulang.`
          );
        }
      }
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
