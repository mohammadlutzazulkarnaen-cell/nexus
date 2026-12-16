export type NexusMode = 'local' | 'public' | 'selfscan';

/**
 * Decides how this page was opened.
 * - local:    the NEXUS backend runs on this computer.
 * - public:   a shared NEXUS backend that asks for an access key.
 * - selfscan: no NEXUS backend here (static host), so the page scans this device.
 */
export async function detectMode(): Promise<NexusMode> {
  try {
    const response = await fetch('/api/public-info', { headers: { Accept: 'application/json' } });
    if (!response.ok) return 'selfscan';
    const type = response.headers.get('content-type') || '';
    if (!type.includes('application/json')) return 'selfscan';
    const data = await response.json();
    return data?.public ? 'public' : 'local';
  } catch {
    return 'selfscan';
  }
}
