import { useCallback, useEffect, useState } from 'react';
import { Avatar, Empty, Icon, PageHead } from '../../components/ui';
import { ErrorNote, Loading, Panel, StatusPill, ago, copyText, post, shortDate, useAct, useLoad, useToast } from '../kit';
import { useInternal } from '../context';
import { api, logout } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { ROLE_LABEL, type Invite, type InvitationRow, type Notice } from '../../lib/types';
import { InviteLink } from './People';

/* Notifications, invitations (admin), profile and settings (admin). */

// ── Notifications ───────────────────────────────────────────────────────────

/** Unread count for the bell, refreshed every minute and whenever the notifications page marks something read. */
export function useUnread() {
  const [n, setN] = useState(0);
  const load = useCallback(async () => {
    try {
      setN(((await api<{ unreadCount: number }>('/notifications?limit=1')) ?? { unreadCount: 0 }).unreadCount);
    } catch {
      /* the bell just stays as it was */
    }
  }, []);
  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(), 60_000);
    const on = () => void load();
    window.addEventListener('auric:notifications', on);
    return () => {
      window.clearInterval(t);
      window.removeEventListener('auric:notifications', on);
    };
  }, [load]);
  return n;
}

export function NotificationsPage() {
  const { data, error, loading, reload } = useLoad<{ notifications: Notice[]; unreadCount: number }>('/notifications?limit=100');
  const { act } = useAct();
  const changed = () => {
    window.dispatchEvent(new Event('auric:notifications'));
    void reload();
  };
  const open = async (n: Notice) => {
    if (!n.readAt) await post(`/notifications/${n.id}/read`).catch(() => undefined);
    changed();
    if (n.data?.link) window.location.hash = n.data.link;
  };
  return (
    <>
      <PageHead eyebrow={data ? `${data.unreadCount} unread` : 'Notifications'} title="Notifications">
        {!!data?.unreadCount && <button className="btn btn-line" onClick={() => void act(() => post('/notifications/read-all'), 'All marked as read.', changed)}>Mark all read</button>}
      </PageHead>
      {loading && !data ? <Loading what="Loading notifications" /> : error && !data ? <ErrorNote message={error} retry={reload} /> : !data?.notifications.length ? (
        <Empty>Nothing yet. You will hear here about tasks, reviews, deliverables and requests.</Empty>
      ) : (
        <Panel>
          <ul className="flex flex-col">
            {data.notifications.map((n) => (
              <li key={n.id} className="border-b border-[var(--line)] last:border-0">
                <button className="flex w-full items-start gap-3 py-3.5 text-left hover:text-gold" onClick={() => void open(n)}>
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.readAt ? 'bg-transparent' : 'bg-gold'}`} aria-label={n.readAt ? 'Read' : 'Unread'} />
                  <span className="min-w-0 flex-1">
                    <span className={`block text-[14.5px] ${n.readAt ? 'text-copy' : 'font-medium text-cream'}`}>{n.title}</span>
                    <span className="block text-[13.5px] text-muted">{n.body}</span>
                  </span>
                  <span className="shrink-0 text-[12px] text-muted">{ago(n.createdAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

// ── Invitations (admin) ─────────────────────────────────────────────────────

export function InvitationsPage() {
  const { data, error, loading, reload } = useLoad<InvitationRow[]>('/workspace/team/invitations');
  const { act, busy } = useAct();
  const toast = useToast();
  const [filter, setFilter] = useState<InvitationRow['status'] | 'all'>('pending');
  // The newest link, shown on the page (with its own Copy button) so it is never lost if copying fails.
  const [fresh, setFresh] = useState<{ name: string; invite: Invite } | null>(null);
  const shown = (data ?? []).filter((i) => filter === 'all' || i.status === filter);
  const resend = (i: InvitationRow) =>
    act(async () => {
      const r = (await post(`/workspace/team/invitations/${i.id}/resend`)) as { link: string; token?: string; expiresAt?: string; emailSent: boolean };
      setFresh({ name: i.name, invite: { token: r.token ?? '', expiresAt: r.expiresAt ?? '', link: r.link, emailSent: r.emailSent } });
      if (r.emailSent) toast(`New link emailed to ${i.email}.`);
      else void copyText(r.link).then((copied) => toast(copied ? 'New link copied. Send it to them yourself.' : 'New link ready below. Copy it and send it to them.'));
    }, 'New invitation made.', reload);
  return (
    <>
      <PageHead eyebrow={`${(data ?? []).filter((i) => i.status === 'pending').length} pending`} title="Invitations">
        <span className="flex gap-2"><a className="btn btn-gold" href="#/team"><Icon name="plus" size={15} /> Invite to AURIC</a><a className="btn btn-line" href="#/companies">Invite a client</a></span>
      </PageHead>
      <div className="no-scrollbar mb-6 flex gap-2 overflow-x-auto" role="group" aria-label="Filter invitations">
        {(['pending', 'accepted', 'expired', 'revoked', 'all'] as const).map((s) => <button key={s} className="chip" aria-pressed={filter === s} onClick={() => setFilter(s)}>{s[0]!.toUpperCase() + s.slice(1)} · {(data ?? []).filter((i) => s === 'all' || i.status === s).length}</button>)}
      </div>
      {fresh && (
        <div className="mb-6">
          <InviteLink invite={fresh.invite} name={fresh.name} />
        </div>
      )}
      {loading && !data ? <Loading what="Loading invitations" /> : error && !data ? <ErrorNote message={error} retry={reload} /> : !shown.length ? (
        <Empty>No {filter === 'all' ? '' : filter} invitations.</Empty>
      ) : (
        <Panel>
          <ul className="flex flex-col">
            {shown.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-3 border-b border-[var(--line)] py-3.5 last:border-0">
                <Avatar name={i.name} size={36} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium">{i.name}</span>
                  <span className="block truncate text-[12.5px] text-muted">{i.email} · {ROLE_LABEL[i.role]}{i.organizationName && i.role === 'client_user' ? ` at ${i.organizationName}` : ''} · {i.status === 'accepted' ? `joined ${shortDate(i.acceptedAt)}` : `expires ${shortDate(i.expiresAt)}`}{i.emailSent ? ' · emailed' : ''}</span>
                </span>
                <StatusPill value={i.status} />
                {i.status === 'pending' && (
                  <span className="flex gap-1">
                    <button className="btn btn-line !min-h-[32px] !px-3 text-[12.5px]" disabled={busy} onClick={() => void resend(i)}>New link</button>
                    <button className="btn btn-ghost !min-h-[32px] !px-3 text-[12.5px]" disabled={busy} onClick={() => { if (window.confirm(`Revoke ${i.name}'s invitation? Their link stops working.`)) void act(() => post(`/workspace/team/invitations/${i.id}/revoke`), 'Invitation revoked.', reload); }}>Revoke</button>
                  </span>
                )}
                {(i.status === 'expired' || i.status === 'revoked') && <button className="btn btn-line !min-h-[32px] !px-3 text-[12.5px]" disabled={busy} onClick={() => void resend(i)}>Invite again</button>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

// ── Profile ─────────────────────────────────────────────────────────────────

export function ProfilePage() {
  const { ctx } = useInternal();
  const { session } = useAuth();
  const { act, busy } = useAct();
  const name = session?.user.displayName ?? session?.user.email ?? '';
  const role = ctx.role === 'admin' ? 'Admin' : ctx.role === 'manager' ? 'Project manager' : ctx.role === 'team' ? 'Team member' : 'Client';
  return (
    <>
      <PageHead eyebrow={ctx.organizationName} title="Profile" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel>
          <div className="flex items-center gap-4">
            <Avatar name={name} size={56} ring />
            <div className="min-w-0">
              <div className="truncate font-display text-[18px] font-bold">{name}</div>
              <div className="truncate text-[14px] text-muted">{session?.user.email}</div>
            </div>
          </div>
          <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-[var(--line)] pt-4">
            <div><dt className="lab !text-[10px]">Role</dt><dd className="mt-1 text-[14px]">{role}</dd></div>
            <div><dt className="lab !text-[10px]">Workspace</dt><dd className="mt-1 text-[14px]">{ctx.organizationName}</dd></div>
          </dl>
        </Panel>
        <Panel title="Security">
          <p className="copy mb-4 !text-[14px]">Signed in on a device you no longer use? Sign out everywhere: every session ends, including this one.</p>
          <button
            className="btn btn-line"
            disabled={busy}
            onClick={() => {
              if (window.confirm('Sign out on every device?')) void act(() => post('/auth/logout-all').then(() => logout()), 'Signed out everywhere.');
            }}
          >
            Sign out everywhere
          </button>
          <p className="mt-4 text-[12.5px] text-muted">To change your name or password, ask an AURIC administrator.</p>
        </Panel>
      </div>
    </>
  );
}

// ── Settings (admin) ────────────────────────────────────────────────────────

type Settings = { emailConfigured: boolean; appUrl: string; roles: { key: string; name: string; description: string; audience: string; permissions: string[] }[] };

export function SettingsPage() {
  const { data, error, loading, reload } = useLoad<Settings>('/workspace/settings');
  if (loading && !data) return <Loading what="Loading settings" />;
  if (error || !data) return <ErrorNote message={error ?? 'Could not load settings.'} retry={reload} />;
  return (
    <>
      <PageHead eyebrow="Workspace" title="Settings" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Email">
          {data.emailConfigured ? (
            <p className="copy !text-[14px]"><span className="text-ok">Email delivery is on.</span> Invitations and notifications are emailed as well as shown in the app.</p>
          ) : (
            <p className="copy !text-[14px]"><span className="text-gold">Email delivery is not set up.</span> Invitation links are shown for you to send, and notifications appear in the app only. To turn email on, set <code className="font-mono text-[12.5px]">AURIC_SMTP_URL</code> and <code className="font-mono text-[12.5px]">AURIC_MAIL_FROM</code> on the server.</p>
          )}
          <p className="mt-3 text-[12.5px] text-muted">Links in emails point to {data.appUrl}</p>
        </Panel>
        <Panel title="Roles">
          <ul className="flex flex-col gap-4">
            {data.roles.map((r) => (
              <li key={r.key}>
                <div className="flex items-baseline gap-2"><span className="font-medium">{r.name}</span><span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-muted">{r.audience === 'client' ? 'Client' : 'AURIC'}</span></div>
                <p className="text-[13.5px] text-muted">{r.description}</p>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[12.5px] text-muted">Roles are assigned when you invite someone, and changed from Work Team. Every permission is checked by the server.</p>
        </Panel>
      </div>
    </>
  );
}
