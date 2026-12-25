// Team mode: what files can go on a task, and how to show them. The database checks the same list
// (new_task_file() in supabase/schema.sql); this lets the app say no before uploading anything.

/** The biggest file a task takes: 10 MB (the storage bucket's limit). */
export const FILE_MAX_BYTES = 10 * 1024 * 1024;
/** The longest file name the database keeps. */
export const FILE_NAME_MAX = 120;

export type FileKind = 'pdf' | 'image' | 'word' | 'excel' | 'powerpoint' | 'text' | 'other';

/** Each allowed ending, its type, and what kind of file it is. */
const TYPES: Record<string, { mime: string; kind: FileKind }> = {
  pdf: { mime: 'application/pdf', kind: 'pdf' },
  jpg: { mime: 'image/jpeg', kind: 'image' },
  jpeg: { mime: 'image/jpeg', kind: 'image' },
  png: { mime: 'image/png', kind: 'image' },
  webp: { mime: 'image/webp', kind: 'image' },
  gif: { mime: 'image/gif', kind: 'image' },
  heic: { mime: 'image/heic', kind: 'image' },
  heif: { mime: 'image/heif', kind: 'image' },
  doc: { mime: 'application/msword', kind: 'word' },
  docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', kind: 'word' },
  xls: { mime: 'application/vnd.ms-excel', kind: 'excel' },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', kind: 'excel' },
  csv: { mime: 'text/csv', kind: 'excel' },
  ppt: { mime: 'application/vnd.ms-powerpoint', kind: 'powerpoint' },
  pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', kind: 'powerpoint' },
  txt: { mime: 'text/plain', kind: 'text' },
};

/** For the file picker: the endings and types it offers. */
export const FILE_ACCEPT = [
  ...Object.keys(TYPES).map((ext) => `.${ext}`),
  ...new Set(Object.values(TYPES).map((t) => t.mime)),
].join(',');

/** What the picker takes, in words. */
export const FILE_TYPES_TEXT = 'PDFs, pictures, and Word, Excel, PowerPoint or text files';

const endingOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name.trim())?.[1].toLowerCase() ?? '';

/** The kind of a file, from its type (or its name when the type isn't known). */
export function fileKind(mime: string | null, name = ''): FileKind {
  const known = Object.values(TYPES).find((t) => t.mime === mime);
  return known?.kind ?? TYPES[endingOf(name)]?.kind ?? 'other';
}

/**
 * How a file opens: pictures and PDFs in the app, text files as text; the rest download
 * (browsers can't show Word, Excel, PowerPoint or iPhone HEIC pictures).
 */
export function previewOf(mime: string | null): 'image' | 'pdf' | 'text' | null {
  if (mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp' || mime === 'image/gif') return 'image';
  if (mime === 'application/pdf') return 'pdf';
  if (mime === 'text/plain' || mime === 'text/csv') return 'text';
  return null;
}

/** "512 bytes", "820 KB", "1.2 MB". */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} byte${bytes === 1 ? '' : 's'}`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** A pasted screenshot is always called "image.png": give it a name that says what it is and when. Real files keep theirs. */
export function nameForPasted(file: File): File {
  const ending = /^image\.(\w+)$/i.exec(file.name)?.[1];
  if (!ending) return file;
  const d = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  const when = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}`;
  return new File([file], `Picture ${when}.${ending}`, { type: file.type });
}

/** Why this file can't go on a task ('' when it can). */
export function fileProblem(file: File): string {
  if (!TYPES[endingOf(file.name)]) return `Only ${FILE_TYPES_TEXT} can be added.`;
  if (file.size === 0) return 'This file is empty.';
  if (file.size > FILE_MAX_BYTES) return `It’s ${formatSize(file.size)}. Files can be up to 10 MB.`;
  return '';
}

/** A name the database takes: very long names are shortened, keeping their ending. */
export function fitName(name: string): string {
  // Like the database: no control characters or slashes.
  const clean = name.replace(/[\u0000-\u001f\u007f/\\]+/g, '').trim();
  const chars = Array.from(clean); // letters, not UTF-16 halves (an emoji counts once, like in the database)
  if (chars.length <= FILE_NAME_MAX) return clean;
  const ending = endingOf(clean);
  // "A very long name….pdf": the start, "…", and the ending.
  return `${chars.slice(0, FILE_NAME_MAX - ending.length - 2).join('').trimEnd()}….${ending}`;
}
