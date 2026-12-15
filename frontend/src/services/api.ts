export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

const KEY_STORAGE = 'nexus.accessKey';

/** Shared access key for a public read-only NEXUS view. Empty when local. */
export function getAccessKey(): string {
  try {
    return window.localStorage.getItem(KEY_STORAGE) || '';
  } catch {
    return '';
  }
}

export function setAccessKey(key: string): void {
  try {
    if (key) window.localStorage.setItem(KEY_STORAGE, key);
    else window.localStorage.removeItem(KEY_STORAGE);
  } catch {
    // Storage can be blocked; the key then lasts for this page only.
  }
}

export function authHeaders(): Record<string, string> {
  const key = getAccessKey();
  return key ? { 'X-Nexus-Key': key } : {};
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const hasBody = options.body !== undefined && options.body !== null;
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: {
      ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      ...authHeaders(),
      ...(options.headers || {}),
    },
  });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const data = await response.json();
      if (typeof data?.detail === 'string') {
        message = data.detail;
      } else if (Array.isArray(data?.detail)) {
        message = data.detail.map((d: any) => d?.msg || String(d)).join('; ');
      }
    } catch {
      // Keep the HTTP status message.
    }
    throw new ApiError(message, response.status);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'Unexpected error';
}

export async function downloadReportPdf(): Promise<{ blob: Blob; filename: string }> {
  const response = await fetch('/api/report/pdf', { headers: authHeaders() });
  if (!response.ok) {
    let message = `PDF export failed (${response.status})`;
    try {
      const data = await response.json();
      if (typeof data?.detail === 'string') message = data.detail;
    } catch {
      // Keep fallback message.
    }
    throw new ApiError(message, response.status);
  }
  const blob = await response.blob();
  const disposition = response.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="?([^";]+)"?/i);
  return { blob, filename: match?.[1] || 'NEXUS_My_Laptop_Future_Report.pdf' };
}
