import { apiUrl } from './api';

const MAX_RESULTS = 20;

export interface TatoebaCandidate {
  id: number;
  text: string;
  translation: string;
  /** Ruby-HTML transcription when Tatoeba has one, else an empty string. */
  ruby: string;
  audioId?: number;
  audioAuthor?: string;
  license: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function number(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function isJapanese(language: string): boolean {
  return language === 'jpn' || language === 'ja' || language.startsWith('ja-');
}

function isEnglish(language: string): boolean {
  return language === 'eng' || language === 'en' || language.startsWith('en-');
}

function englishTranslation(translations: unknown): string {
  if (!Array.isArray(translations)) return '';
  for (const group of translations) {
    if (!Array.isArray(group)) continue;
    for (const entry of group) {
      const sentence = asRecord(entry);
      if (!sentence) continue;
      const language = text(sentence.lang) || text(sentence.lang_tag);
      if (!isEnglish(language)) continue;
      const value = text(sentence.text);
      if (value) return value;
    }
  }
  return '';
}

function rubyHtml(transcriptions: unknown): string {
  if (!Array.isArray(transcriptions)) return '';
  let fallback = '';
  for (const entry of transcriptions) {
    const transcription = asRecord(entry);
    if (!transcription) continue;
    const html = text(transcription.html);
    if (!html) continue;
    if (text(transcription.type) === 'altscript') return html;
    if (!fallback) fallback = html;
  }
  return fallback;
}

function firstAudio(audios: unknown): { id: number; author?: string } | undefined {
  if (!Array.isArray(audios)) return undefined;
  for (const entry of audios) {
    const audio = asRecord(entry);
    if (!audio) continue;
    const id = number(audio.id);
    if (id === undefined) continue;
    return { id, author: text(audio.author) || undefined };
  }
  return undefined;
}

export function normalizeTatoeba(raw: unknown, limit = 12): TatoebaCandidate[] {
  const root = asRecord(raw);
  const results = root && Array.isArray(root.results) ? root.results : [];
  const seen = new Set<string>();
  const candidates: TatoebaCandidate[] = [];

  for (const entry of results) {
    const item = asRecord(entry);
    if (!item) continue;
    const language = text(item.lang) || text(item.lang_tag);
    if (!isJapanese(language)) continue;

    const sentence = text(item.text);
    if (!sentence || seen.has(sentence)) continue;

    seen.add(sentence);
    const audio = firstAudio(item.audios);
    candidates.push({
      id: number(item.id) ?? 0,
      text: sentence,
      translation: englishTranslation(item.translations),
      ruby: rubyHtml(item.transcriptions),
      audioId: audio?.id,
      audioAuthor: audio?.author,
      license: text(item.license) || 'CC BY 2.0 FR',
    });
    if (candidates.length >= limit) break;
  }

  return candidates;
}

export function mergeCandidates(
  ...lists: TatoebaCandidate[][]
): TatoebaCandidate[] {
  const seen = new Set<string>();
  const merged: TatoebaCandidate[] = [];
  for (const list of lists) {
    for (const candidate of list) {
      const key = candidate.id ? `id:${candidate.id}` : `text:${candidate.text}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(candidate);
    }
  }
  return merged;
}

function searchUrl(term: string, hasAudio: boolean): string {
  const params = new URLSearchParams({ query: term, from: 'jpn' });
  if (hasAudio) params.set('has_audio', 'yes');
  return apiUrl(`/api/tatoeba/search?${params.toString()}`);
}

async function requestRaw(
  term: string,
  hasAudio: boolean,
  signal?: AbortSignal
): Promise<unknown> {
  const response = await fetch(searchUrl(term, hasAudio), { signal });
  if (!response.ok) throw new Error(`Tatoeba search failed (${response.status})`);
  return response.json();
}

export async function searchTatoeba(
  query: string,
  signal?: AbortSignal
): Promise<TatoebaCandidate[]> {
  const term = query.trim();
  if (!term) return [];

  // Pull both the native-audio search and the plain Japanese search, then show
  // every result with audio-bearing sentences first. One failed request is
  // tolerated as long as the other succeeds.
  let audio: TatoebaCandidate[] = [];
  let audioError: unknown;
  try {
    audio = normalizeTatoeba(await requestRaw(term, true, signal));
  } catch (error) {
    if (signal?.aborted) throw error;
    audioError = error;
  }

  let plain: TatoebaCandidate[] = [];
  let plainError: unknown;
  try {
    plain = normalizeTatoeba(await requestRaw(term, false, signal));
  } catch (error) {
    if (signal?.aborted) throw error;
    plainError = error;
  }

  if (audioError && plainError) {
    throw plainError instanceof Error ? plainError : new Error('Tatoeba search failed');
  }

  // Array#sort is stable, so audio results keep their relevance order and the
  // non-audio results follow in theirs.
  return mergeCandidates(audio, plain)
    .sort((a, b) => Number(!a.audioId) - Number(!b.audioId))
    .slice(0, MAX_RESULTS);
}

export async function fetchTatoebaAudio(
  audioId: number,
  signal?: AbortSignal
): Promise<Blob> {
  const response = await fetch(apiUrl(`/api/tatoeba/audio/${audioId}`), { signal });
  if (!response.ok) throw new Error(`Tatoeba audio failed (${response.status})`);
  const blob = await response.blob();
  if (blob.size === 0) throw new Error('Tatoeba returned empty audio');
  return blob;
}

export function tatoebaSentenceUrl(id: number): string {
  return `https://tatoeba.org/en/sentences/show/${id}`;
}

export function tatoebaSearchUrl(word: string): string {
  const params = new URLSearchParams({ query: word.trim(), from: 'jpn', to: 'eng' });
  return `https://tatoeba.org/en/sentences/search?${params.toString()}`;
}

export function tatoebaAttribution(
  candidate: TatoebaCandidate,
  withAudio = false
): string {
  const parts = [`Sentence: Tatoeba (${candidate.license})`];
  if (withAudio) {
    parts.push(
      candidate.audioAuthor ? `Audio: Tatoeba — ${candidate.audioAuthor}` : 'Audio: Tatoeba'
    );
  }
  return parts.join(' · ');
}
