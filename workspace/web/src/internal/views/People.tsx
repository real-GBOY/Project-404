import { useState } from 'react';
import { Avatar, Icon } from '../../components/ui';
import { Field, StatusPill, copyText, shortDate, useToast } from '../kit';
import { inviteLink, type Invite, type Person } from '../../lib/types';

/*
 * People rows shared by a company's users and the AURIC team: status, the activation link while pending, and the
 * account actions. The invitation link is always shown and can be copied; it is also emailed when the server has
 * email delivery set up (the API says which).
 */

export function InviteLink({ invite, name }: { invite: Invite; name?: string }) {
  const toast = useToast();
  const link = invite.link ?? inviteLink(invite.token);
  return (
    <div className="flex flex-col gap-2 rounded-[8px] border border-gold/60 bg-[rgba(212,175,55,.06)] p-4">
      <span className="lab !text-gold">Activation link{name ? ` for ${name}` : ''}</span>
      <div className="flex gap-2">
        <input className="field !min-h-[38px] font-mono !text-[12px]" readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Activation link" />
        <button type="button" className="btn btn-gold !min-h-[38px]" onClick={async () => toast((await copyText(link)) ? 'Link copied.' : 'Copy the link from the field.')}>
          <Icon name="link" size={15} /> Copy
        </button>
      </div>
      <span className="text-[12px] text-muted">
        {invite.emailSent ? 'Emailed to them too. ' : 'Email delivery is not set up, so send it to them yourself. '}It works once and expires {shortDate(invite.expiresAt)}.
      </span>
    </div>
  );
}

export function PersonRow({
  person,
  roleLabel,
  onResend,
  onActive,
  onRemove,
  extra,
  isSelf = false,
}: {
  person: Person;
  roleLabel?: string;
  onResend?: () => Promise<Invite | null>;
  onActive?: (active: boolean) => void;
  onRemove?: () => void;
  extra?: React.ReactNode;
  isSelf?: boolean;
}) {
  const [invite, setInvite] = useState<Invite | null>(null);
  return (
    <li className="flex flex-col gap-3 border-b border-[var(--line)] py-4 last:border-0">
      <div className="flex flex-wrap items-center gap-3">
        <Avatar name={person.name} size={40} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-medium">{person.name}{isSelf && <span className="text-muted"> · you</span>}</span>
          <span className="block truncate text-[13px] text-muted">{person.email}</span>
        </span>
        {roleLabel && <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-gold">{roleLabel}</span>}
        <StatusPill value={person.status === 'pending' ? 'pending' : person.status === 'disabled' ? 'deactivated' : 'active'} />
        <span className="flex flex-wrap gap-1">
          {extra}
          {person.status === 'pending' && onResend && (
            <button className="btn btn-line !min-h-[34px] !px-3 text-[12.5px]" onClick={async () => setInvite(await onResend())}>New link</button>
          )}
          {onActive && !isSelf && person.status !== 'pending' && (
            <button className="btn btn-ghost !min-h-[34px] !px-3 text-[12.5px]" onClick={() => onActive(person.status === 'disabled')}>
              {person.status === 'disabled' ? 'Reactivate' : 'Deactivate'}
            </button>
          )}
          {onRemove && !isSelf && (
            <button className="grid h-[34px] w-[34px] place-items-center rounded-full text-muted transition-colors hover:text-gold" aria-label={`Remove ${person.name}`} onClick={onRemove}>
              <Icon name="close" size={14} />
            </button>
          )}
        </span>
      </div>
      {person.status === 'pending' && !invite && person.inviteExpiresAt && (
        <span className="pl-[52px] text-[12.5px] text-muted">Invited · link expires {shortDate(person.inviteExpiresAt)}</span>
      )}
      {invite && <div className="sm:pl-[52px]"><InviteLink invite={invite} name={person.name} /></div>}
    </li>
  );
}

/** Name + email (+ optional extra field); returns the new invitation to show. */
export function InviteForm({ cta, onInvite, children }: { cta: string; onInvite: (v: { name: string; email: string }) => Promise<{ invite: Invite; name: string } | null>; children?: React.ReactNode }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ invite: Invite; name: string } | null>(null);
  return (
    <div className="flex flex-col gap-4">
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const r = await onInvite({ name, email });
          setBusy(false);
          if (r) {
            setMade(r);
            setName('');
            setEmail('');
          }
        }}
      >
        <Field label="Name"><input className="field" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} /></Field>
        <Field label="Email"><input type="email" className="field" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={200} /></Field>
        {children}
        <button className="btn btn-gold self-end justify-self-start" disabled={busy || !name.trim() || !email.trim()}>{cta}</button>
      </form>
      {made && <InviteLink invite={made.invite} name={made.name} />}
    </div>
  );
}
