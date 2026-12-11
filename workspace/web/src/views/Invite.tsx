import { useEffect, useState } from 'react';
import { AuricMark } from '../components/ui';
import { TitleReveal } from '../components/motion/Motion';
import { api, ApiError, logout } from '../lib/api';
import { useAuth } from '../lib/auth';
import { shortDate } from '../internal/kit';
import LangToggle from '../components/LangToggle';
import ThemeToggle from '../components/ThemeToggle';

type Described = { email: string; name: string; organizationName: string; role: string; expiresAt: string };

const ROLE: Record<string, string> = { workspace_admin: 'an AURIC admin', team_member: 'a member of the AURIC team', client_user: 'a client' };

/** Activate an account from an invitation link: choose a password, then sign straight in. */
export default function Invite({ token }: { token: string }) {
  const { session, signIn } = useAuth();
  const [info, setInfo] = useState<Described | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Activate your account · AURIC Workspace';
    api<Described>(`/workspace/invitations/${encodeURIComponent(token)}`)
      .then(setInfo)
      .catch((e) => setProblem(e instanceof ApiError ? e.message : 'We could not check this link. Try again in a moment.'));
  }, [token]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw !== pw2) return setError('The two passwords do not match.');
    setBusy(true);
    setError(null);
    try {
      await api(`/workspace/invitations/${encodeURIComponent(token)}/accept`, { method: 'POST', body: { password: pw } });
    } catch (err) {
      setBusy(false);
      return setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    }
    if (session) await logout(); // someone else was signed in on this browser
    const failed = await signIn(info!.email, pw);
    if (failed) {
      setBusy(false);
      setError(`Your account is active. Sign in with your new password. (${failed})`);
      return;
    }
    window.location.hash = '#/';
  };

  return (
    <main className="grid min-h-screen place-items-center px-5 py-12">
      <span className="fixed end-4 top-4 z-40 flex items-center gap-1"><ThemeToggle /><LangToggle /></span>
      <div className="w-full max-w-[440px]">
        <span className="mb-6 flex items-center gap-3 text-gold">
          <AuricMark size={28} />
          <span className="font-pixel text-[12px] text-cream">A<span className="text-gold">U</span>RIC <span className="text-muted">Workspace</span></span>
        </span>
        {problem ? (
          <div className="panel flex flex-col gap-4 p-6">
            <h1 className="h2">This link does not work</h1>
            <p className="copy !text-[14.5px]">{problem}</p>
            <p className="text-[13px] text-muted">Ask your AURIC contact for a new link.</p>
            <a className="btn btn-line self-start" href="#/">Go to sign in</a>
          </div>
        ) : !info ? (
          <p className="lab" role="status">Checking your invitation…</p>
        ) : (
          <>
            <TitleReveal className="h1 mb-6" lines={[<>Welcome, {info.name.split(' ')[0]}<span className="text-gold">.</span></>]} />
            <form onSubmit={submit} className="panel flex flex-col gap-4 p-6">
              <p className="copy !text-[14.5px]">
                You're joining <span className="text-cream">{info.organizationName}</span> as {ROLE[info.role] ?? 'a member'}. Choose a password to activate your account.
              </p>
              <label className="flex flex-col gap-2">
                <span className="lab">Email</span>
                <input className="field" value={info.email} readOnly autoComplete="username" />
              </label>
              <label className="flex flex-col gap-2">
                <span className="lab">Password</span>
                <input className="field" type="password" autoComplete="new-password" minLength={12} required value={pw} onChange={(e) => setPw(e.target.value)} />
                <span className="text-[12px] text-muted">At least 12 characters.</span>
              </label>
              <label className="flex flex-col gap-2">
                <span className="lab">Confirm password</span>
                <input className="field" type="password" autoComplete="new-password" minLength={12} required value={pw2} onChange={(e) => setPw2(e.target.value)} />
              </label>
              {error && <p role="alert" className="text-[13.5px] text-gold">{error}</p>}
              <button className="btn btn-gold" disabled={busy || pw.length < 12 || !pw2}>{busy ? 'Activating…' : 'Activate and sign in'}</button>
              <p className="text-[12px] text-muted">This link expires {shortDate(info.expiresAt)}.</p>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
