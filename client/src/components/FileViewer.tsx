import { Download, ExternalLink } from 'lucide-react';
import { type FileInfo, formatBytes } from '@apg/shared';
import { errorMessage, fileHref } from '../api.ts';
import { downloadLocal, useLocalUrl } from '../localUrl.ts';
import { inDesktopApp } from '../place.ts';
import { useToast } from '../toasts.tsx';
import { Dialog } from './Dialog.tsx';
import { formatTimestamp } from './ui.tsx';

/** Opens a stored file inside the app: PDFs in the browser's viewer, images as they are, Word files to download. */
export function FileViewer({ file, title, onClose }: { file: FileInfo; title: string; onClose: () => void }) {
  const url = useLocalUrl(fileHref(file));
  const desktop = inDesktopApp();
  const toast = useToast();
  const isPdf = file.mimeType === 'application/pdf';
  const isImage = file.mimeType.startsWith('image/');
  return (
    <Dialog
      title={title}
      description={`${file.originalName} · ${formatBytes(file.sizeBytes)} · uploaded ${formatTimestamp(file.uploadedAt)} by ${file.uploadedBy}`}
      size="full"
      onClose={onClose}
      bodyClassName="viewer-body"
      initialFocus=".dialog-foot a"
      footer={
        <>
          {/* The desktop app has no tabs: the file is shown here, and Download keeps a copy. */}
          {desktop ? null : (
            <a className="btn btn-outline" href={url ?? undefined} target="_blank" rel="noopener">
              <ExternalLink aria-hidden />
              Open in new tab
            </a>
          )}
          <a
            className="btn btn-primary"
            href={fileHref(file, true)}
            download={file.originalName}
            onClick={
              desktop
                ? (event) => {
                    event.preventDefault();
                    downloadLocal(fileHref(file, true), file.originalName).catch((error) => toast(errorMessage(error), 'error'));
                  }
                : undefined
            }
          >
            <Download aria-hidden />
            Download
          </a>
        </>
      }
    >
      {!url ? (
        <div className="empty-state">
          <p>Opening the file…</p>
        </div>
      ) : isPdf ? (
        <iframe className="viewer-frame" src={url} title={`${title}: ${file.originalName}`} />
      ) : isImage ? (
        <div className="viewer-image">
          <img src={url} alt={`${title}: ${file.originalName}`} />
        </div>
      ) : (
        <div className="empty-state">
          <p>Word files can't be shown here.</p>
          <p>Download the file to open it in Word.</p>
        </div>
      )}
    </Dialog>
  );
}
