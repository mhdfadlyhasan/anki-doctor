import { useEffect, useState } from 'react';
import {
  searchTatoeba,
  tatoebaSearchUrl,
  tatoebaSentenceUrl,
  type TatoebaCandidate,
} from '../lib/tatoeba';

interface TatoebaPickerProps {
  word: string;
  selectedId: number | null;
  onPick: (candidate: TatoebaCandidate) => void;
}

type Status = 'idle' | 'loading' | 'ready' | 'error';

export function TatoebaPicker({ word, selectedId, onPick }: TatoebaPickerProps) {
  const [status, setStatus] = useState<Status>('idle');
  const [candidates, setCandidates] = useState<TatoebaCandidate[]>([]);
  const [error, setError] = useState('');
  const [searched, setSearched] = useState('');
  const [refresh, setRefresh] = useState(0);

  const term = word.trim();
  const stale = Boolean(term) && searched !== term;

  useEffect(() => {
    if (!term) {
      setStatus('idle');
      setCandidates([]);
      setSearched('');
      setError('');
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setStatus('loading');
      setError('');
      searchTatoeba(term, controller.signal)
        .then((results) => {
          if (controller.signal.aborted) return;
          setCandidates(results);
          setSearched(term);
          setStatus('ready');
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return;
          setError(err instanceof Error ? err.message : 'Could not reach Tatoeba.');
          setStatus('error');
        });
    }, 500);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [term, refresh]);

  if (!term) {
    return (
      <div className="rounded-lg border border-dashed border-gray-200 px-3 py-3 text-[11px] text-gray-400">
        Start typing a word above to find example sentences from Tatoeba.
      </div>
    );
  }

  const busy = status === 'loading' || stale;

  return (
    <div className="rounded-lg border border-gray-200 bg-white">
      <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-3 py-2">
        <span className="text-[11px] font-medium uppercase tracking-wide text-gray-500">
          Tatoeba sentences
        </span>
        <div className="flex items-center gap-2">
          {busy && <span className="text-[11px] text-gray-400">Searching…</span>}
          {!busy && status === 'ready' && candidates.length > 0 && (
            <span className="text-[11px] text-gray-400">
              {candidates.length} result{candidates.length === 1 ? '' : 's'}
            </span>
          )}
          <a
            href={tatoebaSearchUrl(term)}
            target="_blank"
            rel="noreferrer"
            className="text-[11px] text-gray-500 hover:text-indigo-600"
          >
            Open search
          </a>
          <button
            type="button"
            onClick={() => setRefresh((value) => value + 1)}
            className="text-[11px] text-indigo-600 hover:text-indigo-800"
          >
            Refresh
          </button>
        </div>
      </div>

      <div className="max-h-56 overflow-y-auto p-2">
        {status === 'error' && (
          <p className="px-1 py-2 text-[11px] text-red-600">
            {error}{' '}
            <button
              type="button"
              onClick={() => setRefresh((value) => value + 1)}
              className="font-medium underline"
            >
              Retry
            </button>
          </p>
        )}

        {!busy && status === 'ready' && candidates.length === 0 && (
          <p className="px-1 py-2 text-[11px] text-gray-400">
            No sentences found for “{searched}”.
          </p>
        )}

        {!busy && candidates.length > 0 && (
          <ul className="space-y-1">
            {candidates.map((candidate) => {
              const selected = candidate.id === selectedId;
              return (
                <li
                  key={`${candidate.id}-${candidate.text}`}
                  className="flex items-start gap-1"
                >
                  <button
                    type="button"
                    onClick={() => onPick(candidate)}
                    className={`min-w-0 flex-1 rounded-md border px-2 py-1.5 text-left transition ${
                      selected
                        ? 'border-indigo-300 bg-indigo-50'
                        : 'border-transparent hover:border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    <span className="block text-sm text-gray-900">{candidate.text}</span>
                    <span className="mt-0.5 block text-[11px] text-gray-500">
                      {candidate.translation || 'Translation fetched after you pick.'}
                    </span>
                    <span className="mt-1 flex gap-2 text-[10px] uppercase tracking-wide text-gray-400">
                      <span>Tatoeba</span>
                      {candidate.audioId && <span className="text-emerald-600">audio</span>}
                      {selected && <span className="text-indigo-600">selected</span>}
                    </span>
                  </button>
                  <a
                    href={tatoebaSentenceUrl(candidate.id)}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Open this sentence on Tatoeba"
                    className="mt-1 shrink-0 rounded px-1 text-[10px] font-medium text-gray-400 hover:text-indigo-600"
                  >
                    open
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
