import { useEffect, useState } from 'react';
import { AuricMark } from '../components/ui';
import { TitleReveal } from '../components/motion/Motion';
import { api, ApiError, downloadFile } from '../lib/api';
import { fmtDate, useLang } from '../lib/i18n';
import { t } from '../lib/translate';
import LangToggle from '../components/LangToggle';
import ThemeToggle from '../components/ThemeToggle';

/*
 * Answer a deliverable from an email link, without signing in: see the version, then approve it or ask for changes.
 * The link is personal, works once and expires; the answer is saved as that person's feedback.
 */
type View = {
  state: 'open' | 'used' | 'expired' | 'revoked' | 'superseded';
  decision: 'approved' | 'changes_requested' | null;
  deliverable: { title: string; description: string; projectName: string; companyName: string | null };
  version: { number: number; link: string | null; note: string; fileName: string | null } | null;
  latestVersion: number;
  personName: string;
  expiresAt: string;
};

export default function Approve({ token }: { token: string }) {
  const lang = useLang();
  const [view, setView] = useState<View | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [mode, setMode] = useState<'approve' | 'changes' | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<'approved' | 'changes_requested' | null>(null);

  useEffect(() => {
    document.title = `${t('Review')} · AURIC Workspace`;
    api<View>(`/workspace/approvals/${encodeURIComponent(token)}`)
      .then(setView)
      .catch((e) => setProblem(e instanceof ApiError ? e.message : t('We could not check this link. Try again in a moment.')));
  }, [token]);

  const answer = async (decision: 'approved' | 'changes_requested') => {
    setBusy(true);
    setError(null);
    try {
      await api(`/workspace/approvals/${encodeURIComponent(token)}`, { method: 'POST', body: { decision, comment } });
      setDone(decision);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('Something went wrong. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const closedMessage: Record<Exclude<View['state'], 'open'>, string> = {
    used: t('You already answered with this link. Thank you.'),
    expired: t('This link has expired. Ask AURIC for a new one, or sign in to answer.'),
    revoked: t('A newer link was sent for this. Please use the latest email.'),
    superseded: t('A newer version is waiting for your review. Please use the latest email, or sign in.'),
  };

  return (
    <main className="grid min-h-screen place-items-center px-5 py-12">
      <span className="fixed end-4 top-4 z-40 flex items-center gap-1"><ThemeToggle /><LangToggle /></span>
      <div className="w-full max-w-[560px]">
        <span className="mb-6 flex items-center gap-3 text-gold">
          <AuricMark size={28} />
          <span className="font-pixel text-[12px] text-cream">A<span className="text-gold">U</span>RIC <span className="text-muted">Workspace</span></span>
        </span>

        {problem ? (
          <div className="panel flex flex-col gap-4 p-6">
            <h1 className="h2">{t('This link does not work')}</h1>
            <p className="copy !text-[14.5px]">{problem}</p>
            <a className="btn btn-line self-start" href="#/">{t('Go to sign in')}</a>
          </div>
        ) : !view ? (
          <p className="lab" role="status">{t('Opening your review…')}</p>
        ) : done ? (
          <div className="panel flex flex-col gap-4 p-6" role="status">
            <TitleReveal className="h2" lines={[<>{done === 'approved' ? t('Approved') : t('Changes requested')}<span className="text-gold">.</span></>]} />
            <p className="copy !text-[14.5px]">{done === 'approved' ? t('Thank you. AURIC has your approval and will take it from here.') : t('Thank you. AURIC has your notes and will come back with a new version.')}</p>
            <a className="btn btn-line self-start" href="#/">{t('Open your workspace')}</a>
          </div>
        ) : (
          <>
            <p className="lab mb-3 !text-gold">{view.deliverable.companyName ? `${view.deliverable.companyName} · ` : ''}{view.deliverable.projectName}</p>
            <TitleReveal className="h1 mb-4" lines={[<>{view.deliverable.title}<span className="text-gold">.</span></>]} />
            <p className="copy mb-6 !text-[15px]">{t('Hi')} {view.personName.split(' ')[0]}, {t('please review version')} {view.version?.number ?? view.latestVersion}.</p>

            <div className="panel mb-5 flex flex-col gap-3 p-5">
              {view.deliverable.description && <p className="text-[14.5px] leading-[1.6] text-copy">{view.deliverable.description}</p>}
              {view.version?.note && <p className="rounded-[6px] border border-[var(--line)] bg-ink p-3 text-[14px]"><span className="lab me-2 !text-gold">AURIC</span>{view.version.note}</p>}
              <div className="flex flex-wrap gap-2">
                {view.version?.link && <a className="btn btn-line" href={view.version.link} target="_blank" rel="noreferrer noopener">{t('Open the work')} ↗</a>}
                {view.version?.fileName && (
                  <button className="btn btn-line" onClick={() => void downloadFile(`/workspace/approvals/${encodeURIComponent(token)}/file`, view.version!.fileName!)}>{t('Download')} {view.version.fileName}</button>
                )}
              </div>
            </div>

            {view.state !== 'open' ? (
              <div className="panel flex flex-col gap-3 p-5">
                <p className="copy !text-[14.5px]">{closedMessage[view.state]}</p>
                <a className="btn btn-line self-start" href="#/">{t('Sign in')}</a>
              </div>
            ) : (
              <div className="panel flex flex-col gap-4 p-5">
                {mode === 'changes' ? (
                  <>
                    <label className="flex flex-col gap-2">
                      <span className="lab">{t('What should change?')}</span>
                      <textarea className="field min-h-[120px]" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={5000} autoFocus />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button className="btn btn-gold" disabled={busy || !comment.trim()} onClick={() => void answer('changes_requested')}>{busy ? t('Sending…') : t('Send my notes')}</button>
                      <button className="btn btn-ghost" disabled={busy} onClick={() => setMode(null)}>{t('Back')}</button>
                    </div>
                  </>
                ) : mode === 'approve' ? (
                  <>
                    <label className="flex flex-col gap-2">
                      <span className="lab">{t('A note for AURIC (optional)')}</span>
                      <textarea className="field min-h-[80px]" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={5000} />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button className="btn btn-gold" disabled={busy} onClick={() => void answer('approved')}>{busy ? t('Sending…') : t('Confirm approval')}</button>
                      <button className="btn btn-ghost" disabled={busy} onClick={() => setMode(null)}>{t('Back')}</button>
                    </div>
                  </>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <button className="btn btn-gold" onClick={() => setMode('approve')}>{t('Approve')}</button>
                    <button className="btn btn-line" onClick={() => setMode('changes')}>{t('Ask for changes')}</button>
                  </div>
                )}
                {error && <p role="alert" className="text-[13.5px] text-gold">{error}</p>}
                <p className="text-[12px] text-muted">{t('This link is just for you and works once. It expires on')} {fmtDate(view.expiresAt, undefined, lang)}.</p>
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
