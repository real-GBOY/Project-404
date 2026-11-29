import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, Building2, Clock3, KeyRound, LockKeyhole, MailCheck, ShieldX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { api, ApiError } from "@/lib/http";
import { useSession } from "@/lib/session";

/** The split-screen frame every sign-in screen shares: the MFM line on ink, the form on paper. */
function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-sidebar p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <img src="/logo-light.svg" alt="MFM" className="h-9 w-auto self-start" />
        <div className="relative">
          <div className="absolute -left-12 right-[-48px] top-1/2 h-[18px] -translate-y-1/2 bg-[#2cc5c0]/25" aria-hidden="true" />
          <img src="/logo-light.svg" alt="" className="relative mx-auto w-[68%] opacity-90" aria-hidden="true" />
        </div>
        <div>
          <p className="font-display text-[26px] font-semibold leading-tight tracking-[-0.015em]">
            The MFM website,
            <br />
            <span className="text-[#9fd6cc]">written, reviewed and published here.</span>
          </p>
          <p className="mt-3 text-[13px] text-sidebar-foreground">MFM Workspace · powered by AURIC</p>
        </div>
      </aside>
      <main className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-[400px]">
          <img src="/logo.svg" alt="MFM" className="mb-10 h-8 w-auto lg:hidden" />
          {children}
        </div>
      </main>
    </div>
  );
}

function Heading({ icon, title, text }: { icon: ReactNode; title: string; text?: ReactNode }) {
  return (
    <div className="mb-7">
      <div className="mb-5 flex h-11 w-11 items-center justify-center rounded-xl bg-primary-surface text-primary">{icon}</div>
      <h1 className="font-display text-[24px] font-semibold tracking-[-0.015em] text-foreground">{title}</h1>
      {text ? <p className="mt-1.5 text-[13.5px] text-secondary">{text}</p> : null}
    </div>
  );
}

function FormError({ error }: { error: string | null }) {
  return error ? (
    <div role="alert" className="mb-4 rounded-lg border border-danger-border bg-danger-surface px-3.5 py-2.5 text-[13px] text-danger">
      {error}
    </div>
  ) : null;
}

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : "We couldn’t reach the server. Check your connection and try again.");

export function SignInPage() {
  const { signIn } = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [orgs, setOrgs] = useState<{ organizationId: string; name: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const go = async (organizationId?: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await signIn(email, password, organizationId);
      if (res) setOrgs(res.chooseOrganization);
      else navigate(params.get("next") || "/", { replace: true });
    } catch (e) {
      if (e instanceof ApiError && e.code === "mfm.auth.no_access") navigate("/no-access", { replace: true });
      else setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void go();
  };

  if (orgs) {
    return (
      <AuthFrame>
        <Heading icon={<Building2 className="h-5 w-5" />} title="Choose a workspace" text="Your account belongs to more than one organization." />
        <FormError error={error} />
        <div className="flex flex-col gap-2">
          {orgs.map((o) => (
            <button
              key={o.organizationId}
              onClick={() => void go(o.organizationId)}
              disabled={busy}
              className="group flex items-center justify-between rounded-lg border border-border bg-surface px-4 py-3.5 text-start transition-colors hover:border-primary hover:bg-primary-surface-pale disabled:opacity-60"
            >
              <span className="font-medium text-foreground">{o.name}</span>
              <ArrowRight className="h-4 w-4 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
            </button>
          ))}
        </div>
        <Button variant="link" className="mt-5" onClick={() => setOrgs(null)}>
          Use a different account
        </Button>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame>
      <Heading icon={<LockKeyhole className="h-5 w-5" />} title="Sign in" text="Welcome back to the MFM Workspace." />
      <FormError error={error} />
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="Email">{(p) => <Input {...p} type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />}</Field>
        <Field label="Password">{(p) => <Input {...p} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        <div className="-mt-1 text-end">
          <Link to="/forgot-password" className="text-[12.5px] font-medium text-primary hover:underline">
            Forgot your password?
          </Link>
        </div>
        <Button type="submit" size="lg" loading={busy} disabled={!email || !password}>
          Sign in
        </Button>
      </form>
      <p className="mt-8 text-[12px] text-muted">Accounts are created by your workspace admin.</p>
    </AuthFrame>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/mfm/auth/password/forgot", { method: "POST", anonymous: true, body: { email } });
      setSent(true);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthFrame>
      {sent ? (
        <>
          <Heading icon={<MailCheck className="h-5 w-5" />} title="Check your email" text={<>If an account exists for <b className="text-foreground">{email}</b>, we’ve sent a link to choose a new password. It expires soon.</>} />
          <Button asChild variant="secondary">
            <Link to="/sign-in">Back to sign in</Link>
          </Button>
        </>
      ) : (
        <>
          <Heading icon={<KeyRound className="h-5 w-5" />} title="Reset your password" text="Enter your work email and we’ll send you a reset link." />
          <FormError error={error} />
          <form onSubmit={submit} className="flex flex-col gap-4">
            <Field label="Email">{(p) => <Input {...p} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />}</Field>
            <Button type="submit" size="lg" loading={busy} disabled={!email}>
              Send reset link
            </Button>
            <Link to="/sign-in" className="text-center text-[12.5px] font-medium text-primary hover:underline">
              Back to sign in
            </Link>
          </form>
        </>
      )}
    </AuthFrame>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tooShort = password.length > 0 && password.length < 10;
  const mismatch = confirm.length > 0 && confirm !== password;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/mfm/auth/password/reset", { method: "POST", anonymous: true, body: { token, password } });
      navigate("/sign-in?reset=1", { replace: true });
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };
  if (!token) {
    return (
      <AuthFrame>
        <Heading icon={<KeyRound className="h-5 w-5" />} title="This link is incomplete" text="Open the reset link from your email again, or request a new one." />
        <Button asChild>
          <Link to="/forgot-password">Request a new link</Link>
        </Button>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame>
      <Heading icon={<KeyRound className="h-5 w-5" />} title="Choose a new password" text="At least 10 characters. A short sentence works well." />
      <FormError error={error} />
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="New password" error={tooShort ? "Use at least 10 characters." : null}>
          {(p) => <Input {...p} type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />}
        </Field>
        <Field label="Confirm password" error={mismatch ? "The passwords don’t match." : null}>
          {(p) => <Input {...p} type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />}
        </Field>
        <Button type="submit" size="lg" loading={busy} disabled={password.length < 10 || password !== confirm}>
          Save password
        </Button>
      </form>
    </AuthFrame>
  );
}

export function SessionExpiredPage() {
  return (
    <AuthFrame>
      <Heading icon={<Clock3 className="h-5 w-5" />} title="Your session has expired" text="For your security you’ve been signed out. Sign in again to pick up where you left off." />
      <Button asChild size="lg">
        <Link to="/sign-in">Sign in again</Link>
      </Button>
    </AuthFrame>
  );
}

export function NoAccessPage() {
  return (
    <AuthFrame>
      <Heading icon={<ShieldX className="h-5 w-5" />} title="No access to this workspace" text="Your account is valid, but it hasn’t been given a role in the MFM Workspace. Ask your workspace admin to add you." />
      <Button asChild variant="secondary" size="lg">
        <Link to="/sign-in">Back to sign in</Link>
      </Button>
    </AuthFrame>
  );
}
