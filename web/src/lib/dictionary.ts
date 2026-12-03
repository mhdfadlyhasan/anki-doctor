export interface DictionaryEntry {
  word: string;
  reading: string;
  meanings: string[];
  source: 'jmdict' | 'jlpt';
}

interface CompactEntry {
  word: string;
  reading: string;
  meanings: string[];
}

interface DictionaryIndex {
  byWord: Map<string, CompactEntry>;
  byReading: Map<string, CompactEntry>;
}

let indexPromise: Promise<DictionaryIndex | null> | null = null;

function loadIndex(): Promise<DictionaryIndex | null> {
  if (!indexPromise) {
    indexPromise = fetch(`${import.meta.env.BASE_URL}dict/jmdict-common.json`)
      .then((response) => {
        if (!response.ok) throw new Error(`Dictionary fetch failed (${response.status})`);
        return response.json() as Promise<Record<string, CompactEntry>>;
      })
      .then((data) => {
        const byWord = new Map<string, CompactEntry>();
        const byReading = new Map<string, CompactEntry>();
        for (const entry of Object.values(data)) {
          if (!entry || typeof entry.word !== 'string' || !entry.word) continue;
          byWord.set(entry.word, entry);
          if (
            entry.reading &&
            entry.reading !== entry.word &&
            !byReading.has(entry.reading)
          ) {
            byReading.set(entry.reading, entry);
          }
        }
        return { byWord, byReading };
      })
      .catch(() => null);
  }
  return indexPromise;
}

const GODAN_E_TO_U: Record<string, string> = {
  け: 'く',
  げ: 'ぐ',
  せ: 'す',
  て: 'つ',
  ね: 'ぬ',
  へ: 'ふ',
  め: 'む',
  れ: 'る',
  べ: 'ぶ',
  え: 'う',
};

const GODAN_A_TO_U: Record<string, string> = {
  か: 'く',
  が: 'ぐ',
  さ: 'す',
  た: 'つ',
  な: 'ぬ',
  は: 'ふ',
  ま: 'む',
  ら: 'る',
  ば: 'ぶ',
  わ: 'う',
};

function* deconjugate(word: string): Generator<string> {
  if (word === 'できる' || word === '出来る') yield 'する';
  if (word === 'こられる' || word === 'こさせる' || word === '来られる') yield 'くる';
  if (word === 'される') yield 'する';

  if (word.endsWith('られる')) yield word.slice(0, -3) + 'る';
  if (word.endsWith('させる')) yield word.slice(0, -3) + 'る';

  if (word.endsWith('る')) {
    const stem = word.slice(0, -1);
    const last = stem[stem.length - 1];
    if (last && GODAN_E_TO_U[last]) yield stem.slice(0, -1) + GODAN_E_TO_U[last];
  }

  if (word.endsWith('れる') || word.endsWith('せる')) {
    const stem = word.slice(0, -2);
    const last = stem[stem.length - 1];
    if (last && GODAN_A_TO_U[last]) yield stem.slice(0, -1) + GODAN_A_TO_U[last];
  }
}

async function lookupLocal(word: string): Promise<DictionaryEntry | null> {
  const index = await loadIndex();
  if (!index) return null;
  for (const form of [word, ...deconjugate(word)]) {
    const entry = index.byWord.get(form) ?? index.byReading.get(form);
    if (entry) {
      return {
        word: entry.word,
        reading: entry.reading,
        meanings: entry.meanings,
        source: 'jmdict',
      };
    }
  }
  return null;
}

interface JlptWord {
  word?: unknown;
  furigana?: unknown;
  meaning?: unknown;
}

async function lookupJlpt(
  word: string,
  signal?: AbortSignal
): Promise<DictionaryEntry | null> {
  for (const form of [word, ...deconjugate(word)]) {
    if (signal?.aborted) return null;
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const response = await fetch(
        `https://jlpt-vocab-api.vercel.app/api/words?word=${encodeURIComponent(form)}`,
        { signal: controller.signal }
      );
      if (!response.ok) continue;
      const data = (await response.json()) as { words?: JlptWord[] };
      const first = Array.isArray(data.words) ? data.words[0] : undefined;
      const foundWord = typeof first?.word === 'string' ? first.word.trim() : '';
      const reading = typeof first?.furigana === 'string' ? first.furigana.trim() : '';
      const meaning = typeof first?.meaning === 'string' ? first.meaning : '';
      const meanings = meaning
        .split(/;\s*/)
        .map((item) => item.trim())
        .filter(Boolean);
      if (foundWord && meanings.length > 0) {
        return { word: foundWord, reading, meanings, source: 'jlpt' };
      }
    } catch {
      if (signal?.aborted) return null;
      return null;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }
  return null;
}

export async function lookupWord(
  value: string,
  signal?: AbortSignal
): Promise<DictionaryEntry | null> {
  const word = value.trim();
  if (!word) return null;
  const local = await lookupLocal(word);
  if (local || signal?.aborted) return local;
  return lookupJlpt(word, signal);
}

export function formatMeanings(meanings: string[], limit = 3): string {
  return meanings.slice(0, limit).join('; ');
}
