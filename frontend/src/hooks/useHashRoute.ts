import { useEffect, useState } from 'react';
import type { PageId } from '../types';

export const PAGES: PageId[] = [
  'overview', 'hardware', 'analysis', 'compare', 'report',
  'cpu', 'memory', 'gpu', 'storage', 'network',
  'processes', 'control', 'launcher', 'intelligence', 'logs', 'settings',
];

export function parseHash(hash: string): PageId {
  const raw = hash.replace(/^#\/?/, '').split(/[?/]/)[0].toLowerCase();
  return (PAGES as string[]).includes(raw) ? (raw as PageId) : 'overview';
}

export function useHashRoute(): PageId {
  const [page, setPage] = useState<PageId>(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => {
      setPage(parseHash(window.location.hash));
      window.scrollTo({ top: 0, behavior: 'auto' });
    };
    window.addEventListener('hashchange', onChange);
    if (!window.location.hash) window.history.replaceState(null, '', '#/overview');
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return page;
}

export function navigate(page: PageId) {
  if (window.location.hash === `#/${page}`) return;
  window.location.hash = `#/${page}`;
}
