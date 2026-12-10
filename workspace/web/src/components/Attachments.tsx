import { Icon } from './ui';
import { downloadFile } from '../lib/api';
import type { Attachment } from '../lib/types';

/** Attached files (on a request or a milestone): download them, and add more when allowed. */
export function Attachments({ files, canAdd, onAdd, busy, label = 'Attachments' }: { files: Attachment[]; canAdd: boolean; onAdd: (f: File) => void; busy: boolean; label?: string }) {
  if (!files.length && !canAdd) return null;
  return (
    <div className="flex flex-col gap-2">
      <span className="lab">{label}</span>
      {files.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {files.map((x) => (
            <li key={x.id}>
              <button className="chip" aria-label={`Download ${x.name}`} onClick={() => void downloadFile(`/workspace/files/${x.id}/download`, x.name)}>
                <Icon name="files" size={13} /> {x.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {canAdd && (
        <label className={`btn btn-line self-start !min-h-[32px] !px-3 text-[12.5px] ${busy ? 'pointer-events-none opacity-60' : ''}`}>
          <Icon name="plus" size={13} /> Add a file
          <input type="file" className="sr-only" aria-label="Add a file" onChange={(e) => { const x = e.target.files?.[0]; if (x) onAdd(x); e.target.value = ''; }} />
        </label>
      )}
    </div>
  );
}
