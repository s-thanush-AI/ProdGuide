export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, options);
  } catch {
    throw new ApiError('Cannot reach the ProdGuide backend. Make sure the server is running.', 0);
  }
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const message = (data && typeof data === 'object' && 'error' in data) ? String(data.error) : `Request failed (${res.status})`;
    const code = (data && typeof data === 'object' && 'code' in data) ? String(data.code) : undefined;
    throw new ApiError(message, res.status, code);
  }
  return data as T;
}

export function apiGet<T>(path: string) {
  return apiFetch<T>(path);
}

export function apiPost<T>(path: string, body: unknown) {
  return apiFetch<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export async function apiUpload<T>(path: string, file: File, mode: 'replace' | 'append') {
  const form = new FormData();
  form.append('file', file);
  form.append('mode', mode);
  return apiFetch<T>(path, { method: 'POST', body: form });
}
