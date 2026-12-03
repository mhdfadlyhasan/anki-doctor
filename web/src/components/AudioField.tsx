import { useId, useState } from 'react';
import type { MediaAttachment } from '../types';
import { attachFile, isAudioFile } from '../lib/media';

interface AudioFieldProps {
  label: string;
  media?: MediaAttachment;
  onChange: (media: MediaAttachment | undefined) => void;
  onError: (message: string) => void;
}

export function AudioField({ label, media, onChange, onError }: AudioFieldProps) {
  const inputId = useId();
  const [busy, setBusy] = useState(false);

  const applyFile = async (file: File) => {
    if (!isAudioFile(file)) {
      onError('Please choose an audio file.');
      return;
    }
    setBusy(true);
    try {
      onChange(await attachFile('audio', file));
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Could not attach that audio file.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500">
        {label}
      </span>
      <div className="flex items-center gap-2">
        <input
          id={inputId}
          type="file"
          accept="audio/*"
          className="block w-full text-xs text-gray-500 file:mr-3 file:rounded-md file:border-0 file:bg-gray-100 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-gray-700 hover:file:bg-gray-200"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void applyFile(file);
            event.target.value = '';
          }}
        />
        {media && (
          <button
            type="button"
            onClick={() => onChange(undefined)}
            className="shrink-0 text-xs text-red-600 hover:text-red-800"
          >
            Remove
          </button>
        )}
      </div>
      {busy && <p className="mt-1 text-[11px] text-gray-400">Attaching…</p>}
      {media && (
        <div className="mt-2 space-y-1">
          <audio controls src={media.dataUrl} className="w-full" />
          <p className="truncate text-[11px] text-gray-400">{media.filename}</p>
        </div>
      )}
    </div>
  );
}
