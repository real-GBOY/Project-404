import { useState } from 'react';
import { AuricMark } from '../components/ui';
import { useAuth } from '../lib/auth';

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

  return (
    <main className="grid min-h-screen place-items-center px-5 py-12">
      <div className="w-full max-w-[420px]">
        <div className="mb-8 flex items-center gap-3 text-gold">
          <AuricMark size={28} />
          <span className="font-pixel text-[12px] text-cream">
            A<span className="text-gold">U</span>RIC <span className="text-muted">Workspace</span>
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
            <h1 className="h2">Sign in</h1>
            <p className="copy !text-[14px]">Your projects, requests and deliverables with AURIC, in one place.</p>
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
      </div>
    </main>
  );
}
