import { AnimatePresence, motion } from 'framer-motion';
import { useState, type ReactNode } from 'react';
import { CLIENT, can } from '../lib/data';
import { when } from '../lib/format';
import { useStore, type Route } from '../lib/store';
import { useAuth } from '../lib/auth';
import { Avatar, EASE, Icon, Logo, Sheet, SheetHead } from './ui';

const NAV = [
  { key: 'overview', label: 'Overview', href: '#/' },
  { key: 'sun', label: 'Sun View', href: '#/sun' },
  { key: 'projects', label: 'Projects', href: '#/projects' },
  { key: 'requests', label: 'Requests', href: '#/requests' },
  { key: 'deliverables', label: 'Deliverables', href: '#/deliverables' },
  { key: 'messages', label: 'Messages', href: '#/messages' },
] as const;

const section = (r: Route) => (r.view === 'project' ? 'projects' : r.view);

function useBadges() {
  const { s } = useStore();
  return {
    requests: s.requests.filter((r) => r.status === 'awaiting-you').length,
    deliverables: can('approve:deliverable') ? s.deliverables.filter((d) => d.status === 'awaiting').length : 0,
  } as Record<string, number>;
}

function Badge({ n, dot = false }: { n?: number; dot?: boolean }) {
  if (!n) return null;
  return dot ? (
    <span className="absolute right-[18px] top-[8px] h-[7px] w-[7px] rounded-full bg-gold" aria-hidden="true" />
  ) : (
    <span className="ml-auto grid h-[20px] min-w-[20px] place-items-center rounded-full bg-gold px-[6px] font-mono text-[10.5px] font-semibold text-[#141414]">{n}</span>
  );
}

function Sidebar({ route }: { route: Route }) {
  const { signOut } = useAuth();
  const badges = useBadges();
  const active = section(route);
  return (
    <aside className="sticky top-0 hidden h-screen shrink-0 flex-col border-r border-[var(--line)] bg-ink md:flex md:w-[76px] lg:w-[248px]">
      <a href="#/" className="flex h-[72px] items-center justify-center border-b border-[var(--line)] lg:justify-start lg:px-6">
        <span className="hidden lg:inline">
          <Logo />
        </span>
        <span className="lg:hidden">
          <Logo word={false} />
        </span>
      </a>

      <div className="hidden px-6 pb-2 pt-7 lg:block">
        <span className="lab">Workspace</span>
        <div className="mt-2 font-display text-[15px] font-normal tracking-[-0.005em]">{CLIENT.company}</div>
      </div>

      <nav className="flex flex-col gap-1 px-3 pt-4 lg:pt-3" aria-label="Workspace">
        {NAV.map((n) => {
          const on = active === n.key;
          return (
            <a
              key={n.key}
              href={n.href}
              aria-current={on ? 'page' : undefined}
              title={n.label}
              className={`relative flex h-11 items-center justify-center gap-3 rounded-[4px] text-[14px] transition-colors lg:justify-start lg:px-3 ${on ? 'bg-surface text-cream' : 'text-muted hover:bg-surface hover:text-cream'}`}
            >
              {on && <motion.span layoutId="nav-mark" className="absolute left-0 top-[10px] h-6 w-[2px] bg-gold" transition={{ duration: 0.35, ease: EASE }} />}
              <Icon name={n.key} className={on ? 'text-gold' : ''} />
              <span className="hidden lg:inline">{n.label}</span>
              <span className="hidden lg:contents">
                <Badge n={badges[n.key]} />
              </span>
              <span className="lg:hidden">
                <Badge n={badges[n.key]} dot />
              </span>
            </a>
          );
        })}
      </nav>

      <div className="mt-auto flex flex-col gap-1 border-t border-[var(--line)] px-3 py-4">
        <button onClick={() => void signOut()} title="Sign out" className="flex h-11 items-center justify-center gap-3 rounded-[4px] text-[14px] text-muted transition-colors hover:bg-surface hover:text-cream lg:justify-start lg:px-3">
          <Icon name="close" />
          <span className="hidden lg:inline">Sign out</span>
        </button>
        <div className="mt-2 hidden items-center gap-3 px-3 lg:flex">
          <Avatar id={CLIENT.user.id} size={32} />
          <div className="min-w-0">
            <div className="truncate text-[14px] font-medium">{CLIENT.user.name}</div>
            <div className="truncate text-[12px] text-muted">{CLIENT.user.role}</div>
          </div>
        </div>
      </div>
    </aside>
  );
}

function TopBar({ onBell }: { onBell: () => void }) {
  const { s } = useStore();
  const unread = s.notices.filter((n) => !n.read).length;
  return (
    <div className="sticky top-0 z-30 flex h-[60px] items-center justify-between gap-4 border-b border-[var(--line)] bg-[rgba(10,10,11,.92)] px-4 backdrop-blur md:h-[72px] md:px-8 xl:px-12">
      <div className="flex min-w-0 items-center gap-3">
        <a href="#/" className="md:hidden">
          <Logo word={false} />
        </a>
        <span className="truncate font-display text-[14px] font-normal tracking-[-0.005em] md:hidden">{CLIENT.company}</span>
        <span className="lab hidden !text-[10.5px] md:inline">
          Private to {CLIENT.company}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <a href="#/requests/new" className="btn btn-gold hidden sm:inline-flex">
          <Icon name="plus" size={16} /> New request
        </a>
        <button onClick={onBell} aria-label={`Notifications, ${unread} unread`} className="relative grid h-10 w-10 place-items-center rounded-[4px] border border-[var(--line-strong)] text-copy transition-colors hover:border-gold hover:text-gold">
          <Icon name="bell" />
          {unread > 0 && <span className="absolute -right-[5px] -top-[5px] grid h-[18px] min-w-[18px] place-items-center rounded-full bg-gold px-1 font-mono text-[10px] font-semibold text-[#141414]">{unread}</span>}
        </button>
        <span className="md:hidden">
          <Avatar id={CLIENT.user.id} size={34} />
        </span>
      </div>
    </div>
  );
}

function MobileNav({ route }: { route: Route }) {
  const badges = useBadges();
  const active = section(route);
  return (
    <nav aria-label="Workspace" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-[var(--line)] bg-ink pb-[env(safe-area-inset-bottom)] md:hidden">
      {NAV.map((n) => {
        const on = active === n.key;
        return (
          <a key={n.key} href={n.href} aria-current={on ? 'page' : undefined} className={`relative flex h-[62px] flex-col items-center justify-center gap-[5px] text-[10.5px] ${on ? 'text-cream' : 'text-muted'}`}>
            {on && <motion.span layoutId="tab-mark" className="absolute top-0 h-[2px] w-8 bg-gold" transition={{ duration: 0.35, ease: EASE }} />}
            <Icon name={n.key} className={on ? 'text-gold' : ''} />
            {n.label}
            <Badge n={badges[n.key]} dot />
          </a>
        );
      })}
    </nav>
  );
}

function Notifications({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { s, dispatch } = useStore();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const list = s.notices.filter((n) => filter === 'all' || !n.read);
  return (
    <Sheet open={open} onClose={onClose} label="Notifications">
      <SheetHead eyebrow="Notifications" title="What's new" onClose={onClose} />
      <div className="flex items-center justify-between gap-3 px-5 py-4 md:px-7">
        <div className="flex gap-2" role="tablist">
          {(['all', 'unread'] as const).map((f) => (
            <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)} className="chip capitalize">
              {f}
            </button>
          ))}
        </div>
        <button className="btn btn-ghost !min-h-[34px] !px-0 text-[13px]" onClick={() => dispatch({ type: 'read-all' })}>
          Mark all read
        </button>
      </div>
      <ul className="px-5 pb-8 md:px-7">
        <AnimatePresence initial={false}>
          {list.map((n) => (
            <motion.li key={n.id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, height: 0 }} className="border-t border-[var(--line)]">
              <a
                href={n.href}
                onClick={() => {
                  dispatch({ type: 'read', id: n.id });
                  onClose();
                }}
                className="group flex items-start gap-3 py-4"
              >
                <span className={`mt-[7px] h-[6px] w-[6px] shrink-0 ${n.read ? 'bg-transparent' : 'bg-gold'}`} />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className={`text-[14.5px] leading-[1.45] transition-colors group-hover:text-gold ${n.read ? 'text-copy' : 'text-cream'}`}>{n.text}</span>
                  <span className="lab !text-[10px]">{when(n.at)}</span>
                </span>
                <Icon name="arrow" size={16} className="mt-1 text-muted transition-colors group-hover:text-gold" />
              </a>
            </motion.li>
          ))}
        </AnimatePresence>
        {list.length === 0 && <li className="copy border-t border-[var(--line)] py-8 text-center !text-[14px]">You're all caught up.</li>}
      </ul>
    </Sheet>
  );
}

function Toast() {
  const { s } = useStore();
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[80px] z-[60] flex justify-center px-4 md:bottom-8">
      <AnimatePresence>
        {s.toast && (
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }} transition={{ duration: 0.3, ease: EASE }} className="flex items-center gap-3 rounded-[4px] bg-cream px-4 py-3 text-[14px] font-medium text-[#141414]">
            <Icon name="check" size={16} />
            {s.toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function Shell({ route, children }: { route: Route; children: ReactNode }) {
  const [bell, setBell] = useState(false);
  return (
    <div className="flex min-h-screen bg-ink">
      <Sidebar route={route} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onBell={() => setBell(true)} />
        <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 pb-[110px] pt-7 md:px-8 md:pb-16 md:pt-10 xl:px-12">{children}</main>
      </div>
      <MobileNav route={route} />
      <Notifications open={bell} onClose={() => setBell(false)} />
      <Toast />
    </div>
  );
}
