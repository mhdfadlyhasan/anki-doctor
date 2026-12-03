import type { MediaAttachment } from '../types';

const EXTENSION_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
  'image/avif': 'avif',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
};

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

function extensionFromName(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot === -1 || dot === name.length - 1) return '';
  const ext = name.slice(dot + 1).toLowerCase();
  return /^[a-z0-9]{1,5}$/.test(ext) ? ext : '';
}

export function extensionFor(file: File): string {
  const named = extensionFromName(file.name);
  if (named) return named;
  const mime = (file.type || '').toLowerCase();
  if (EXTENSION_BY_MIME[mime]) return EXTENSION_BY_MIME[mime];
  const slash = mime.indexOf('/');
  if (slash !== -1) {
    const subtype = mime.slice(slash + 1).replace(/[^a-z0-9]+/g, '');
    if (subtype) return subtype.slice(0, 5);
  }
  return file.type.startsWith('audio/') ? 'mp3' : 'png';
}

export function isImageFile(file: File): boolean {
  if (file.type.startsWith('image/')) return true;
  return /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(file.name);
}

export function isAudioFile(file: File): boolean {
  if (file.type.startsWith('audio/')) return true;
  return /\.(mp3|ogg|wav|m4a|webm)$/i.test(file.name);
}

export function makeMediaFilename(kind: 'image' | 'audio', file: File): string {
  const ext = extensionFor(file);
  const random = Math.random().toString(36).slice(2, 8);
  return `ankidoctor-${kind}-${Date.now()}-${random}.${ext}`;
}

export function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file'));
    reader.readAsDataURL(blob);
  });
}

export async function attachmentFromBlob(
  kind: 'image' | 'audio',
  filename: string,
  blob: Blob
): Promise<MediaAttachment> {
  if (blob.size > MAX_ATTACHMENT_BYTES) {
    throw new Error(
      `Attachment is ${formatBytes(blob.size)}; the limit is ${formatBytes(MAX_ATTACHMENT_BYTES)}.`
    );
  }
  return {
    filename,
    dataUrl: await readBlobAsDataUrl(blob),
    mime: blob.type || (kind === 'image' ? 'image/png' : 'audio/mpeg'),
  };
}

export async function attachFile(
  kind: 'image' | 'audio',
  file: File
): Promise<MediaAttachment> {
  return attachmentFromBlob(kind, makeMediaFilename(kind, file), file);
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',');
  if (comma === -1) throw new Error('Invalid data URL');
  const meta = dataUrl.slice(0, comma);
  const payload = dataUrl.slice(comma + 1);
  const mimeMatch = /data:([^;,]+)/.exec(meta);
  const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';

  if (/;base64$/i.test(meta)) {
    const binary = atob(payload);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  const decoded = decodeURIComponent(payload);
  return new Blob([decoded], { type: mime });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function firstImageFromClipboard(data: DataTransfer | null): File | null {
  if (!data) return null;
  for (const item of Array.from(data.items)) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) return file;
    }
  }
  for (const file of Array.from(data.files)) {
    if (isImageFile(file)) return file;
  }
  return null;
}
