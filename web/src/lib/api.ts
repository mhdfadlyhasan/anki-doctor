// Base origin for the optional server-side proxies (Tatoeba, DeepL).
// Empty means same-origin: `python -m ankidoctor web` and the Vite dev proxy.
// A GitHub Pages build sets VITE_API_BASE to a static API worker.
const apiBase = (import.meta.env.VITE_API_BASE ?? '').replace(/\/+$/, '');

export function apiUrl(path: string): string {
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${apiBase}${suffix}`;
}
