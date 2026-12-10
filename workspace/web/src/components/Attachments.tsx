import { useState } from 'react';
import { Icon } from './ui';
import { downloadFile } from '../lib/api';
import { fileSize, type Attachment } from '../lib/types';
import { t } from '../lib/translate';

/*
 * Attached files (on a request or a milestone). Each file is one tidy row: a type badge, the name and its size, a
 * download button (the name downloads too), and, for people allowed to, a button to detach it. Staff also see
 * whether the client can see the file.
 */
export function Attachments({
  files,
  canAdd,
  onAdd,
  onDetach,
  busy,
  label = 'Attachments',
  showVisibility = false,
}: {
  files: Attachment[];
  canAdd: boolean;
  onAdd: (f: File) => void;
  /** Take the file off this milestone (it stays among the project's files). */
  onDetach?: (f: Attachment) => void;
  busy: boolean;
  label?: string;
  showVisibility?: boolean;
}) {
  const [downloading, setDownloading] = useState<string | null>(null);
  if (!files.length && !canAdd) return null;
  const download = async (x: Attachment) => {
    setDownloading(x.id);
    try {
      await downloadFile(`/workspace/files/${x.id}/download`, x.name);
    } finally {
      setDownloading(null);
    }
  };
  return (
    <div className="flex flex-col gap-2">
      <span className="lab">{t(label)}</span>
      {files.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {files.map((x) => (
            <li key={x.id} className="group flex min-w-0 items-center gap-2.5 rounded-[8px] border border-[var(--line)] bg-ink py-1.5 pe-1.5 ps-2.5 transition-colors hover:border-[var(--line-strong)]">
              <span className="grid h-7 w-9 shrink-0 place-items-center rounded-[5px] border border-[var(--line-strong)] font-mono text-[9.5px] uppercase tracking-[0.06em] text-gold" aria-hidden="true">{ext(x.name)}</span>
              <button type="button" className="min-w-0 flex-1 text-start" onClick={() => void download(x)} title={x.name}>
                <span className="block truncate text-[13.5px] leading-tight group-hover:text-gold">{x.name}</span>
                <span className="block truncate text-[11.5px] leading-tight text-muted">
                  {fileSize(x.byteSize)}
                  {showVisibility && x.visibility && <> · <span className={x.visibility === 'internal' ? '' : 'text-gold'}>{t(x.visibility === 'internal' ? 'Internal' : 'Shared with client')}</span></>}
                </span>
              </button>
              <button
                type="button"
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-[rgba(220,167,51,.1)] hover:text-gold disabled:opacity-50"
                aria-label={`${t('Download')} ${x.name}`}
                disabled={downloading === x.id}
                onClick={() => void download(x)}
              >
                <Icon name="download" size={15} />
              </button>
              {onDetach && x.canEdit !== false && (
                <button
                  type="button"
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition-colors hover:text-gold disabled:opacity-50"
                  aria-label={`${t('Detach')} ${x.name}`}
                  title={t('Take it off this milestone (it stays in the project files)')}
                  disabled={busy}
                  onClick={() => onDetach(x)}
                >
                  <Icon name="close" size={13} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canAdd && (
        <label className={`btn btn-line self-start !min-h-[32px] !px-3 text-[12.5px] ${busy ? 'pointer-events-none opacity-60' : ''}`}>
          <Icon name="plus" size={13} /> {t('Add a file')}
          <input type="file" className="sr-only" aria-label={t('Add a file')} onChange={(e) => { const x = e.target.files?.[0]; if (x) onAdd(x); e.target.value = ''; }} />
        </label>
      )}
    </div>
  );
}

const ext = (name: string) => (/\.([A-Za-z0-9]{1,5})$/.exec(name)?.[1] ?? 'file').slice(0, 4);
