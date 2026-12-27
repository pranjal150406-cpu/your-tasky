import { Download, ExternalLink, File as AnyFile, FileImage, FileSpreadsheet, FileText, ImageOff, Presentation, X } from 'lucide-react';
import { useCallback, useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBackCloses } from '../hooks/useBackCloses';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useScrollLock } from '../hooks/useScrollLock';
import { gotNoAnswer } from '../services/internet';
import { loadPicture, readyPicture } from '../services/pictures';
import { taskFileService } from '../services/taskFiles';
import { fileKind, formatSize, previewOf } from '../utils/files';

/** What opening a file needs to know (a file in a task's list, or the file of a chat line). */
export interface OpenableFile {
  path: string;
  name: string;
  mime: string | null;
  size?: number | null;
}

/** A small picture for the kind of file: PDF / Word / text, picture, spreadsheet, slides. */
export function FileIcon({ mime, name, size = 18 }: { mime: string | null; name: string; size?: number }) {
  const kind = fileKind(mime, name);
  const Icon =
    kind === 'image' ? FileImage : kind === 'excel' ? FileSpreadsheet : kind === 'powerpoint' ? Presentation : kind === 'other' ? AnyFile : FileText;
  return (
    <span className={`file-icon file-${kind}`} aria-hidden="true">
      <Icon size={size} />
    </span>
  );
}

/** Downloads a file: a link that works for 10 minutes and tells the browser to save it under its name. */
export async function downloadFile(file: OpenableFile): Promise<void> {
  const url = await taskFileService!.url(file.path, file.name);
  const a = document.createElement('a');
  a.href = url;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
}

/**
 * Opening files from a list or a chat: pictures, PDFs and text files open in the viewer; the rest download
 * (browsers can't show Word, Excel or PowerPoint files). `viewer` goes somewhere on the page; `error` says
 * why a download didn't start.
 */
export function useFileOpener() {
  const [viewing, setViewing] = useState<OpenableFile | null>(null);
  const [error, setError] = useState('');
  const close = useCallback(() => setViewing(null), []);
  // Back closes the file, not what it was opened from.
  useBackCloses(`file${useId()}`, viewing !== null, () => {
    close();
    return true;
  });
  const open = useCallback((file: OpenableFile) => {
    setError('');
    if (previewOf(file.mime)) setViewing(file);
    else downloadFile(file).catch((err: unknown) => setError(err instanceof Error ? err.message : 'The file couldn’t be downloaded.'));
  }, []);
  // On the page itself (not inside the window it was opened from), so it sits above every window.
  const viewer = viewing ? createPortal(<FileViewer file={viewing} onClose={close} />, document.body) : null;
  return { open, viewer, error, setError };
}

/** A text file shows up to this many characters (it's there to glance at; Download has the rest). */
const TEXT_SHOWN = 200_000;

/** A file, opened in the app over everything else: a picture, a PDF, or a text file. */
export default function FileViewer({ file, onClose }: { file: OpenableFile; onClose: () => void }) {
  useScrollLock(); // the page behind doesn't scroll
  const kind = previewOf(file.mime);
  // Phones can't show a PDF inside a page: they get a button that opens it in their own PDF viewer.
  const touch = useMediaQuery('(hover: none) and (pointer: coarse)');
  const pdfHere = kind === 'pdf' && !touch;
  // A picture that's here already (fetched when the list opened) shows at once.
  const [url, setUrl] = useState<string | null>(() => (kind === 'image' ? readyPicture(file.path) : null));
  const [shown, setShown] = useState<string | null>(null); // what the page shows: a PDF's own copy, or text
  const [error, setError] = useState('');
  const [broken, setBroken] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let active = true;
    let copy = '';
    (async () => {
      if (kind === 'image') {
        const picture = await loadPicture({ path: file.path, mime: file.mime, size: file.size });
        // Unpacked before it's shown, so it comes whole, not in stripes. (If it can't be, the page says so.)
        const img = new Image();
        img.src = picture;
        await img.decode().catch(() => {});
        if (active) setUrl(picture);
        return;
      }
      const link = await taskFileService!.url(file.path);
      if (!active) return;
      setUrl(link);
      if (kind !== 'text' && !pdfHere) return;
      const res = await fetch(link);
      if (!res.ok) throw new Error(res.status === 404 ? 'This file isn’t there any more. It may have been removed.' : 'The file couldn’t be opened.');
      if (kind === 'text') {
        const text = await res.text();
        if (active) setShown(text.length > TEXT_SHOWN ? `${text.slice(0, TEXT_SHOWN)}\n\n… (Download it to see the rest.)` : text);
      } else {
        // A copy made in this page, so the browser's PDF viewer shows it whatever the file server allows.
        copy = URL.createObjectURL(new Blob([await res.arrayBuffer()], { type: 'application/pdf' }));
        if (active) setShown(copy);
        else URL.revokeObjectURL(copy);
      }
    })().catch((err: unknown) => {
      if (!active) return;
      setError(err instanceof Error && !gotNoAnswer(err.message) ? err.message : 'The file couldn’t be opened. Check your internet connection and try again.');
    });
    return () => {
      active = false;
      if (copy) URL.revokeObjectURL(copy);
    };
  }, [file.path, file.mime, file.size, kind, pdfHere]);

  // Escape closes the viewer only, not the window under it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  async function download() {
    setDownloading(true);
    try {
      await downloadFile(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The file couldn’t be downloaded.');
    } finally {
      setDownloading(false);
    }
  }

  let body;
  if (error) body = <p className="form-error viewer-message">{error}</p>;
  else if (!url || ((kind === 'text' || pdfHere) && shown === null)) body = <div className="spinner" />;
  else if (kind === 'image') {
    body = broken ? (
      <p className="viewer-message muted">
        <ImageOff size={28} />
        This picture can’t be shown here. Download it to see it.
      </p>
    ) : (
      <img className="viewer-image" src={url} alt={file.name} onError={() => setBroken(true)} />
    );
  } else if (pdfHere) body = <iframe className="viewer-pdf" src={shown!} title={file.name} />;
  else if (kind === 'pdf') {
    body = (
      <div className="viewer-message">
        <FileIcon mime={file.mime} name={file.name} size={34} />
        <a className="btn btn-primary" href={url} target="_blank" rel="noopener noreferrer">
          <ExternalLink size={16} />
          <span>Open the PDF</span>
        </a>
        <span className="muted">It opens in your phone’s PDF viewer.</span>
      </div>
    );
  } else body = <pre className="viewer-text">{shown}</pre>;

  return (
    <div className="viewer-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`viewer ${pdfHere ? 'viewer--pdf' : ''}`} role="dialog" aria-modal="true" aria-labelledby="viewer-title">
        <header className="viewer-header">
          <FileIcon mime={file.mime} name={file.name} />
          <div className="viewer-title">
            <h2 id="viewer-title" title={file.name}>{file.name}</h2>
            {file.size != null && <span>{formatSize(file.size)}</span>}
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void download()} disabled={downloading} title="Save it on this device">
            {downloading ? <span className="btn-spinner" /> : <Download size={15} />}
            <span className="viewer-download-text">Download</span>
          </button>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>
        <div className="viewer-body">{body}</div>
      </div>
    </div>
  );
}
