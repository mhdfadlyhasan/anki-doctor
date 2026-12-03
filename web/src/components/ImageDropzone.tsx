import { useId, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import type { MediaAttachment } from '../types';
import { attachFile, firstImageFromClipboard, formatBytes } from '../lib/media';

interface ImageDropzoneProps {
  image?: MediaAttachment;
  imageUrl: string;
  onChangeImage: (image: MediaAttachment | undefined) => void;
  onChangeUrl: (url: string) => void;
  onError: (message: string) => void;
}

export function ImageDropzone({
  image,
  imageUrl,
  onChangeImage,
  onChangeUrl,
  onError,
}: ImageDropzoneProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [urlBroken, setUrlBroken] = useState(false);

  const applyFile = async (file: File) => {
    setBusy(true);
    try {
      const attachment = await attachFile('image', file);
      onChangeImage(attachment);
      onChangeUrl('');
      setUrlBroken(false);
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Could not attach that image.');
    } finally {
      setBusy(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = firstImageFromClipboard(event.dataTransfer);
    if (file) {
      void applyFile(file);
    } else if (event.dataTransfer.files.length > 0) {
      onError('That file is not an image.');
    }
  };

  const preview = image?.dataUrl ?? imageUrl.trim();
  const size = image ? estimateDataUrlBytes(image.dataUrl) : 0;

  return (
    <div className="space-y-2">
      <label
        htmlFor={inputId}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-5 text-center transition ${
          dragging
            ? 'border-indigo-400 bg-indigo-50'
            : 'border-gray-300 bg-gray-50 hover:border-indigo-300 hover:bg-indigo-50/40'
        }`}
      >
        {preview ? (
          <img
            src={preview}
            alt={image ? image.filename : 'Image preview'}
            className="max-h-40 rounded-lg object-contain"
            onError={() => setUrlBroken(true)}
            onLoad={() => setUrlBroken(false)}
          />
        ) : (
          <>
            <span className="text-2xl" aria-hidden="true">
              🖼️
            </span>
            <span className="mt-1 text-sm font-medium text-gray-700">
              Paste an image (⌘V / Ctrl+V)
            </span>
            <span className="text-xs text-gray-500">
              …or drop a file here, or click to choose one
            </span>
          </>
        )}
        <span className="mt-2 text-[11px] text-gray-400">
          {busy ? 'Attaching…' : 'PNG, JPG, GIF, WebP · bundled into the .apkg'}
        </span>
        <input
          id={inputId}
          ref={inputRef}
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void applyFile(file);
            event.target.value = '';
          }}
        />
      </label>

      {preview && (
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-500">
          <span className="max-w-full truncate">{image ? image.filename : imageUrl}</span>
          {image && <span className="text-gray-400">· {formatBytes(size)}</span>}
          {urlBroken && <span className="text-red-600">preview failed — check the URL</span>}
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="text-indigo-600 hover:text-indigo-800"
          >
            Replace
          </button>
          <button
            type="button"
            onClick={() => {
              onChangeImage(undefined);
              onChangeUrl('');
              setUrlBroken(false);
            }}
            className="text-red-600 hover:text-red-800"
          >
            Remove
          </button>
        </div>
      )}

      <input
        type="url"
        value={imageUrl}
        disabled={Boolean(image)}
        onChange={(event) => {
          onChangeUrl(event.target.value);
          setUrlBroken(false);
        }}
        placeholder={
          image ? 'Remove the attached image to use a URL instead' : '…or paste an image URL (https://…)'
        }
        className="w-full rounded-lg border border-gray-200 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-200 disabled:cursor-not-allowed disabled:bg-gray-50 disabled:text-gray-400"
      />
    </div>
  );
}

function estimateDataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  if (comma === -1) return 0;
  const payload = dataUrl.slice(comma + 1);
  return Math.floor((payload.length * 3) / 4);
}
