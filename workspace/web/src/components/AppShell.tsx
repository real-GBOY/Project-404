import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState, type ReactNode } from 'react';
import { EASE, Icon, Logo } from './ui';
import { useAuth } from '../lib/auth';
import { ToastProvider } from '../internal/kit';
import { useUnread } from '../internal/views/Account';
import LangToggle from './LangToggle';
import ThemeToggle from './ThemeToggle';
import { InstallButton } from './PwaNotices';

/*
 * The one shell every experience uses (admin, team member, client): a sidebar on desktop, an icon rail on tablets,
 * a bottom bar on phones, the page area with the website's enter motion, and a toast.
 */

export type NavItem = { key: string; label: string; href: string; icon: string; short?: string };

const parse = (hash: string) => hash.replace(/^#\/?/, '').split('?')[0]!.split('/').filter(Boolean);

export function useHashPath() {
  const [h, setH] = useState(() => parse(window.location.hash));
  useEffect(() => {
    const on = () => setH(parse(window.location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return h;
}

export default function AppShell({ eyebrow, title, nav, active, banner, children, pageKey, topExtra }: { eyebrow: string; title: string; nav: NavItem[]; active: string; banner: string; children: ReactNode; pageKey: string; topExtra?: ReactNode }) {
  const { session, signOut } = useAuth();
  const [toast, setToast] = useState<string | null>(null);
  const unread = useUnread();
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3800);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
    setMoreOpen(false);
  }, [pageKey]);

  return (
    <ToastProvider value={setToast}>
      <div className="flex min-h-screen bg-ink">
        <aside className="sticky top-0 hidden h-screen shrink-0 flex-col border-r border-[var(--line)] bg-ink md:flex md:w-[76px] lg:w-[248px]">
          <a href="#/" className="flex h-[72px] items-center justify-center border-b border-[var(--line)] lg:justify-start lg:px-6">
            <span className="hidden lg:inline"><Logo /></span>
            <span className="lg:hidden"><Logo word={false} /></span>
          </a>
          <div className="hidden px-6 pb-2 pt-7 lg:block">
            <span className="lab !text-gold">{eyebrow}</span>
            <div className="mt-2 truncate font-display text-[15px] font-bold tracking-[-0.02em]">{title}</div>
          </div>
          <nav className="flex flex-col gap-1 px-3 pt-4 lg:pt-3" aria-label="Main">
            {nav.map((n) => {
              const on = active === n.key;
              return (
                <a key={n.key} href={n.href} aria-current={on ? 'page' : undefined} title={n.label}
                  className={`relative flex h-11 items-center justify-center gap-3 rounded-[4px] text-[14px] transition-colors lg:justify-start lg:px-3 ${on ? 'bg-surface text-cream' : 'text-muted hover:bg-surface hover:text-cream'}`}>
                  {on && <motion.span layoutId="nav-bar" className="absolute inset-y-2 left-0 w-[2px] bg-gold" transition={{ duration: 0.35, ease: EASE }} />}
                  <Icon name={n.icon} />
                  <span className="hidden lg:inline">{n.label}</span>
                </a>
              );
            })}
          </nav>
          <div className="mt-auto flex flex-col gap-1 border-t border-[var(--line)] px-3 py-4">
            <button onClick={() => void signOut()} title="Sign out" className="flex h-11 items-center justify-center gap-3 rounded-[4px] text-[14px] text-muted transition-colors hover:bg-surface hover:text-cream lg:justify-start lg:px-3">
              <Icon name="close" /><span className="hidden lg:inline">Sign out</span>
            </button>
            <div className="hidden truncate px-3 text-[12px] text-muted lg:block">{session?.user.displayName ?? session?.user.email}</div>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="sticky top-0 z-30 box-content flex h-[60px] items-center pt-[env(safe-area-inset-top)] justify-between gap-4 border-b border-[var(--line)] bg-ink/[.92] px-4 backdrop-blur md:h-[72px] md:px-8 xl:px-12">
            <a href="#/" className="flex items-center gap-3 md:hidden"><Logo word={false} /><span className="truncate font-display text-[14px] font-bold">{title}</span></a>
            <span className="lab hidden !text-[10.5px] md:inline">{banner}</span>
            <span className="flex items-center gap-2">
              {topExtra}
              <InstallButton />
              <ThemeToggle />
              <LangToggle />
              <a href="#/notifications" className="relative grid h-[38px] w-[38px] place-items-center rounded-full text-muted transition-colors hover:bg-surface hover:text-cream" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}>
                <Icon name="bell" size={19} />
                {unread > 0 && <span className="absolute end-[3px] top-[3px] grid min-w-[17px] place-items-center rounded-full bg-gold px-1 text-[10px] font-bold leading-[17px] text-[#141414]">{unread > 99 ? '99+' : unread}</span>}
              </a>
              <a href="#/profile" className="hidden h-[38px] items-center gap-2 rounded-full px-2 text-[13px] text-muted transition-colors hover:bg-surface hover:text-cream md:flex" aria-label="Profile"><Icon name="user" size={17} /></a>
              <button onClick={() => void signOut()} className="btn btn-line !min-h-[34px] !px-3 text-[12.5px] md:hidden">Sign out</button>
            </span>
          </div>
          <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 pb-[110px] pt-7 md:px-8 md:pb-16 md:pt-10 xl:px-12">
            <motion.div key={pageKey} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: EASE }}>
              {children}
            </motion.div>
          </main>
        </div>

        {/* Phone bottom bar: up to five items; the rest open from "More". */}
        {(() => {
          const many = nav.length > 5;
          const shown = many ? nav.slice(0, 4) : nav;
          const rest = many ? nav.slice(4) : [];
          return (
            <>
              {moreOpen && many && (
                <div className="fixed inset-x-3 bottom-[78px] z-40 flex flex-col rounded-[8px] border border-[var(--line-strong)] bg-surface p-2 md:hidden" role="menu">
                  {rest.map((n) => (
                    <a key={n.key} href={n.href} role="menuitem" onClick={() => setMoreOpen(false)} className={`flex items-center gap-3 rounded-[4px] px-3 py-3 text-[14px] ${active === n.key ? 'text-gold' : 'text-cream'}`}>
                      <Icon name={n.icon} size={18} />{n.label}
                    </a>
                  ))}
                </div>
              )}
              <nav className="fixed inset-x-0 bottom-0 z-40 grid border-t border-[var(--line)] bg-ink/[.96] pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden" style={{ gridTemplateColumns: `repeat(${shown.length + (many ? 1 : 0)}, minmax(0, 1fr))` }} aria-label="Main">
                {shown.map((n) => {
                  const on = active === n.key;
                  return (
                    <a key={n.key} href={n.href} aria-current={on ? 'page' : undefined} className={`relative flex flex-col items-center gap-1 py-3 text-[11px] ${on ? 'text-cream' : 'text-muted'}`}>
                      {on && <span className="absolute inset-x-6 top-0 h-[2px] bg-gold" />}
                      <Icon name={n.icon} size={20} />
                      <span className="max-w-full truncate px-1">{n.short ?? n.label}</span>
                    </a>
                  );
                })}
                {many && (
                  <button onClick={() => setMoreOpen((o) => !o)} aria-expanded={moreOpen} className={`relative flex flex-col items-center gap-1 py-3 text-[11px] ${rest.some((n) => n.key === active) ? 'text-cream' : 'text-muted'}`}>
                    <Icon name="more" size={20} />
                    More
                  </button>
                )}
              </nav>
            </>
          );
        })()}

        <AnimatePresence>
          {toast && (
            <motion.div role="status" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="fixed bottom-24 left-1/2 z-50 max-w-[90vw] -translate-x-1/2 rounded-[4px] border border-[var(--line-strong)] bg-surface px-5 py-3 text-[14px] md:bottom-6">
              {toast}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </ToastProvider>
  );
}
