import { useState } from 'react';
import { AuricMark } from '../components/ui';
import { SpinningBadge, TitleReveal } from '../components/motion/Motion';
import { useAuth } from '../lib/auth';
import { login as probe } from '../lib/api';
import LangToggle from '../components/LangToggle';
import ThemeToggle from '../components/ThemeToggle';

type TestAccount = { label: string; email: string; password: string; note: string; org?: string };

/**
 * Development only: accounts listed in the git-ignored `.env.local` (VITE_DEV_ACCOUNTS). In a production
 * build `import.meta.env.DEV` is false, so this list is empty and the passwords are not bundled.
 */
const TEST_ACCOUNTS: TestAccount[] = import.meta.env.DEV ? (JSON.parse((import.meta.env.VITE_DEV_ACCOUNTS as string | undefined) ?? '[]') as TestAccount[]) : [];

/** Sign in to the workspace; people who belong to several organizations then choose one. */
export default function SignIn() {
  const { signIn, choices } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (organizationId?: string) => {
    setBusy(true);
    setError(null);
    const e = await signIn(choices?.email ?? email.trim(), choices?.password ?? password, organizationId);
    setError(e);
    setBusy(false);
  };

  const quick = async (a: TestAccount) => {
    setBusy(true);
    setError(null);
    let org: string | undefined;
    if (a.org) {
      try {
        org = (await probe(a.email, a.password)).organizations.find((o) => o.name === a.org)?.organizationId;
      } catch {
        /* the normal sign-in below reports the problem */
      }
    }
    setError(await signIn(a.email, a.password, org));
    setBusy(false);
  };

  return (
    <main className="grid min-h-screen place-items-center px-5 py-12">
      <span className="fixed end-4 top-4 z-40 flex items-center gap-1"><ThemeToggle /><LangToggle /></span>
      <div className="w-full max-w-[420px]">
        <div className="mb-8 flex items-center justify-between gap-6">
          <div className="flex flex-col gap-5">
            <span className="flex items-center gap-3 text-gold">
              <AuricMark size={28} />
              <span className="font-pixel text-[12px] text-cream">
                A<span className="text-gold">U</span>RIC <span className="text-muted">Workspace</span>
              </span>
            </span>
            <TitleReveal className="h1" lines={['Welcome', <>back<span className="text-gold">.</span></>]} />
          </div>
          <span className="hidden shrink-0 sm:block">
            <SpinningBadge text="AURIC · WORKSPACE · PROJECTS · SUNS · " size={124} />
          </span>
        </div>

        {choices ? (
          <div className="panel p-6">
            <h1 className="h2 mb-2">Choose a workspace</h1>
            <p className="copy mb-5 !text-[14px]">You belong to more than one. You can switch later.</p>
            <ul className="flex flex-col gap-2">
              {choices.organizations.map((o) => (
                <li key={o.organizationId}>
                  <button className="btn btn-line w-full justify-between" disabled={busy} onClick={() => void submit(o.organizationId)}>
                    {o.name}
                  </button>
                </li>
              ))}
            </ul>
            {error && <p role="alert" className="mt-4 text-[13.5px] text-gold">{error}</p>}
          </div>
        ) : (
          <form
            className="panel flex flex-col gap-4 p-6"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <label className="flex flex-col gap-2">
              <span className="lab">Email</span>
              <input className="field" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="flex flex-col gap-2">
              <span className="lab">Password</span>
              <input className="field" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            {error && <p role="alert" className="text-[13.5px] text-gold">{error}</p>}
            <button type="submit" className="btn btn-gold" disabled={busy || !email || !password}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
            <p className="lab !normal-case !tracking-normal !text-[12px]">Accounts are created by your AURIC team. Ask them if you need access.</p>
          </form>
        )}

        {TEST_ACCOUNTS.length > 0 && !choices && (
          <section className="panel mt-6 p-5" aria-label="Test accounts">
            <div className="mb-1 flex items-center justify-between"><h2 className="h3">Test accounts</h2><span className="tag text-gold">Development only</span></div>
            <p className="mb-4 text-[12.5px] text-muted">One click signs in. These exist only on this machine and never ship in a production build.</p>
            <ul className="flex flex-col gap-2">
              {TEST_ACCOUNTS.map((a) => (
                <li key={a.email}>
                  <button type="button" disabled={busy} onClick={() => void quick(a)} className="flex w-full flex-col items-start gap-[2px] rounded-[4px] border border-[var(--line)] px-4 py-3 text-left transition-colors hover:border-gold">
                    <span className="text-[14px] font-medium">{a.label}</span>
                    <span className="text-[12px] text-muted">{a.note}</span>
                    <span className="font-mono text-[11px] text-muted">{a.email}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </main>
  );
}
