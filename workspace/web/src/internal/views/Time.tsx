import { useMemo, useState } from 'react';
import { Empty, Icon, PageHead, Sheet, SheetHead } from '../../components/ui';
import { Select } from '../../components/Select';
import { DatePicker } from '../../components/DatePicker';
import { ErrorNote, Field, Loading, Panel, del, patch, post, useAct, useLoad } from '../kit';
import { useInternal } from '../context';
import { fmtDate, toISODate, todayISO, useLang, weekStart } from '../../lib/i18n';
import { t } from '../../lib/translate';
import { elapsedSeconds, fmtClock, fmtMinutes, parseDuration, refreshTimer, startTimer, stopTimer, useRunningTimer, useTick, type TimeEntry } from '../../lib/time';
import type { Person, ProjectSummary, TaskSummary } from '../../lib/types';

/*
 * Time tracking screens: the Time panel on a task (timer, log time, the task's entries) and the timesheet (your time,
 * or your team's on the projects you manage, by day, with totals and a CSV export).
 */

// ── On a task ───────────────────────────────────────────────────────────────

export function TaskTimePanel({ taskId, projectId }: { taskId: string; projectId: string }) {
  const { act, busy } = useAct();
  const timer = useRunningTimer();
  const now = useTick(!!timer && timer.taskId === taskId);
  const { data, reload } = useLoad<TimeEntry[]>(`/workspace/time?taskId=${taskId}`);
  const [logging, setLogging] = useState(false);
  const mine = timer?.taskId === taskId;
  const total = (data ?? []).reduce((n, e) => n + e.minutes, 0);
  return (
    <Panel title={t('Time')} aside={<span className="font-mono text-[12px] text-muted">{fmtMinutes(total)}</span>}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {mine ? (
          <button className="btn btn-gold !min-h-[36px]" disabled={busy} onClick={() => void act(async () => { await stopTimer(); }, t('Timer stopped. Time logged.'), reload)}>
            <span className="font-mono tabular-nums">{fmtClock(elapsedSeconds(timer.startedAt, now))}</span> · {t('Stop')}
          </button>
        ) : (
          <button className="btn btn-line !min-h-[36px]" disabled={busy} onClick={() => void act(async () => { await startTimer({ projectId, taskId }); }, timer ? t('Timer moved to this task.') : t('Timer started.'), reload)}>
            <Icon name="play" size={14} /> {t('Start timer')}
          </button>
        )}
        <button className="btn btn-ghost !min-h-[36px]" onClick={() => setLogging(true)}><Icon name="plus" size={14} /> {t('Log time')}</button>
      </div>
      <EntryList entries={data ?? []} onChanged={reload} compact />
      {logging && <LogTimeSheet projectId={projectId} taskId={taskId} onClose={() => setLogging(false)} onDone={reload} />}
    </Panel>
  );
}

// ── Timesheet ───────────────────────────────────────────────────────────────

type Range = 'this_week' | 'last_week' | 'this_month' | 'last_month';

function rangeDates(r: Range, first: number): [string, string] {
  const d = new Date();
  if (r === 'this_month' || r === 'last_month') {
    const m = r === 'this_month' ? d.getMonth() : d.getMonth() - 1;
    return [toISODate(new Date(d.getFullYear(), m, 1)), toISODate(new Date(d.getFullYear(), m + 1, 0))];
  }
  const back = (d.getDay() - first + 7) % 7;
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - back - (r === 'last_week' ? 7 : 0));
  return [toISODate(start), toISODate(new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6))];
}

export function TimePage() {
  const { can } = useInternal();
  const lang = useLang();
  const review = can('review:time');
  const [range, setRange] = useState<Range>('this_week');
  const [projectId, setProjectId] = useState('');
  const [userId, setUserId] = useState('');
  const [logging, setLogging] = useState(false);
  const [from, to] = rangeDates(range, weekStart(lang));
  const qs = `from=${from}&to=${to}${projectId ? `&projectId=${projectId}` : ''}${userId ? `&userId=${userId}` : ''}`;
  const { data, error, loading, reload } = useLoad<TimeEntry[]>(`/workspace/time?${qs}`);
  const projects = useLoad<ProjectSummary[]>('/workspace/projects');
  const team = useLoad<Pick<Person, 'userId' | 'name' | 'role' | 'status'>[]>(review ? '/workspace/team' : null);

  const total = (data ?? []).reduce((n, e) => n + e.minutes, 0);
  const billable = (data ?? []).filter((e) => e.billable).reduce((n, e) => n + e.minutes, 0);
  const byProject = useMemo(() => {
    const m = new Map<string, { name: string; minutes: number }>();
    for (const e of data ?? []) m.set(e.projectId, { name: e.projectName, minutes: (m.get(e.projectId)?.minutes ?? 0) + e.minutes });
    return [...m.values()].sort((a, b) => b.minutes - a.minutes);
  }, [data]);
  const days = useMemo(() => {
    const m = new Map<string, TimeEntry[]>();
    for (const e of data ?? []) m.set(e.workDate, [...(m.get(e.workDate) ?? []), e]);
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [data]);

  const exportCsv = () => {
    const rows = [['Date', 'Person', 'Project', 'Task', 'Minutes', 'Hours', 'Billable', 'Invoiced', 'Note']];
    for (const e of data ?? []) rows.push([e.workDate, e.userName ?? '', e.projectName, e.taskTitle ?? '', String(e.minutes), (e.minutes / 60).toFixed(2), e.billable ? 'yes' : 'no', e.invoiced ? 'yes' : 'no', e.note]);
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `auric-time-${from}-to-${to}.csv` });
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <PageHead eyebrow={review ? t('Your time and your team’s') : t('Your time')} title={t('Timesheet')}>
        <button className="btn btn-line" onClick={exportCsv} disabled={!data?.length}><Icon name="download" size={15} /> {t('Export CSV')}</button>
        <button className="btn btn-gold" onClick={() => setLogging(true)}><Icon name="plus" size={15} /> {t('Log time')}</button>
      </PageHead>

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('Period')}>
          {(['this_week', 'last_week', 'this_month', 'last_month'] as const).map((r) => (
            <button key={r} className="chip" aria-pressed={range === r} onClick={() => setRange(r)}>{t({ this_week: 'This week', last_week: 'Last week', this_month: 'This month', last_month: 'Last month' }[r])}</button>
          ))}
        </div>
        <div className="w-[220px]">
          <Select value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="Project" placeholder={t('All projects')}>
            <option value="">{t('All projects')}</option>
            {(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </div>
        {review && (
          <div className="w-[200px]">
            <Select value={userId} onChange={(e) => setUserId(e.target.value)} aria-label="Person" placeholder={t('Everyone')}>
              <option value="">{t('Everyone')}</option>
              {(team.data ?? []).filter((p) => p.role !== 'client_user').map((p) => <option key={p.userId} value={p.userId}>{p.name}</option>)}
            </Select>
          </div>
        )}
        <span className="lab ms-auto">{fmtDate(from, { day: 'numeric', month: 'short' }, lang)} – {fmtDate(to, undefined, lang)}</span>
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Stat label={t('Total')} value={fmtMinutes(total)} />
        <Stat label={t('Billable')} value={fmtMinutes(billable)} gold />
        <div className="rounded-[8px] border border-[var(--line)] bg-bg p-5">
          <span className="lab">{t('By project')}</span>
          {!byProject.length ? <p className="mt-2 text-[13px] text-muted">—</p> : (
            <ul className="mt-2 flex flex-col gap-1.5">
              {byProject.slice(0, 4).map((p) => (
                <li key={p.name} className="flex items-center gap-2 text-[13px]">
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  <span className="font-mono text-muted">{fmtMinutes(p.minutes)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {loading && !data ? <Loading what={t('Loading time')} /> : error && !data ? <ErrorNote message={error} retry={reload} /> : !days.length ? (
        <Empty>{t('No time in this period yet. Start a timer on a task, or log time.')}</Empty>
      ) : (
        <div className="flex flex-col gap-5">
          {days.map(([day, entries]) => (
            <Panel key={day} title={fmtDate(day, { weekday: 'long', day: 'numeric', month: 'long' }, lang)} aside={<span className="font-mono text-[12px] text-muted">{fmtMinutes(entries.reduce((n, e) => n + e.minutes, 0))}</span>}>
              <EntryList entries={entries} onChanged={reload} showPerson={review} />
            </Panel>
          ))}
        </div>
      )}
      {logging && <LogTimeSheet onClose={() => setLogging(false)} onDone={reload} />}
    </>
  );
}

function Stat({ label, value, gold = false }: { label: string; value: string; gold?: boolean }) {
  return (
    <div className="rounded-[8px] border border-[var(--line)] bg-bg p-5">
      <span className="lab">{label}</span>
      <div className={`mt-2 font-display text-[30px] font-bold tracking-tight ${gold ? 'text-gold' : ''}`}>{value}</div>
    </div>
  );
}

// ── Entries ─────────────────────────────────────────────────────────────────

function EntryList({ entries, onChanged, compact = false, showPerson = false }: { entries: TimeEntry[]; onChanged: () => void; compact?: boolean; showPerson?: boolean }) {
  const { act, busy } = useAct();
  const lang = useLang();
  const timer = useRunningTimer();
  const now = useTick(entries.some((e) => e.running));
  const [editing, setEditing] = useState<TimeEntry | null>(null);
  if (!entries.length) return <p className="copy !text-[14px]">{t('No time logged yet.')}</p>;
  return (
    <>
      <ul className="flex flex-col">
        {entries.map((e) => (
          <li key={e.id} className="flex flex-wrap items-center gap-3 border-b border-[var(--line)] py-2.5 last:border-0">
            <span className="w-[72px] shrink-0 font-mono text-[13px] tabular-nums text-cream">{e.running ? fmtClock(elapsedSeconds(e.startedAt, now)) : fmtMinutes(e.minutes)}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px]">{e.note || e.taskTitle || e.projectName}</span>
              <span className="block truncate text-[12px] text-muted">
                {compact ? fmtDate(e.workDate, undefined, lang) : `${e.projectName}${e.taskTitle ? ` · ${e.taskTitle}` : ''}`}
                {showPerson && e.userName ? ` · ${e.userName}` : ''}
                {!e.billable && ` · ${t('Not billable')}`}
              </span>
            </span>
            {e.running && <span className="lab !text-gold">{t('Running')}</span>}
            {e.invoiced && <span className="lab !text-gold" title={t('On an invoice: it can no longer be changed')}>{t('Invoiced')}</span>}
            {!e.invoiced && !e.running && (
              <>
                <button className="btn btn-ghost !min-h-[30px] !px-2.5 text-[12px]" aria-label={`${t('Edit')} ${fmtMinutes(e.minutes)}`} onClick={() => setEditing(e)}><Icon name="edit" size={13} /></button>
                <button
                  className="grid h-[30px] w-[30px] place-items-center rounded-full text-muted hover:text-gold disabled:opacity-50"
                  aria-label={`${t('Delete')} ${fmtMinutes(e.minutes)}`}
                  disabled={busy}
                  onClick={() => { if (window.confirm(t('Delete this time entry?'))) void act(() => del(`/workspace/time/${e.id}`), t('Time entry deleted.'), onChanged); }}
                >
                  <Icon name="close" size={13} />
                </button>
              </>
            )}
            {e.running && timer?.id === e.id && (
              <button className="btn btn-gold !min-h-[30px] !px-3 text-[12px]" disabled={busy} onClick={() => void act(async () => { await stopTimer(); }, t('Timer stopped. Time logged.'), onChanged)}>{t('Stop')}</button>
            )}
          </li>
        ))}
      </ul>
      {editing && <EditTimeSheet entry={editing} onClose={() => setEditing(null)} onDone={onChanged} />}
    </>
  );
}

// ── Sheets ──────────────────────────────────────────────────────────────────

function DurationField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const minutes = parseDuration(value);
  return (
    <Field label={t('Time spent')} hint={value && minutes == null ? t('Try 1h 30m, 1:30, 90m or 1.5') : minutes ? `= ${fmtMinutes(minutes)}` : t('e.g. 1h 30m, 1:30, 90m')}>
      <input className="field" value={value} onChange={(e) => onChange(e.target.value)} placeholder="1h 30m" inputMode="text" aria-label={t('Time spent')} required />
    </Field>
  );
}

function LogTimeSheet({ projectId, taskId, onClose, onDone }: { projectId?: string; taskId?: string; onClose: () => void; onDone: () => void }) {
  const { act, busy } = useAct();
  const projects = useLoad<ProjectSummary[]>(projectId ? null : '/workspace/projects');
  const [f, setF] = useState({ projectId: projectId ?? '', taskId: taskId ?? '', workDate: todayISO(), duration: '', note: '', billable: true });
  const tasks = useLoad<TaskSummary[]>(f.projectId && !taskId ? `/workspace/tasks?projectId=${f.projectId}` : null);
  const minutes = parseDuration(f.duration);
  const ok = !!f.projectId && !!minutes && minutes >= 1 && minutes <= 1440;
  return (
    <Sheet open onClose={onClose} label={t('Log time')}>
      <SheetHead eyebrow={t('Time')} title={t('Log time')} onClose={onClose} />
      <form
        className="flex flex-col gap-5 p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          const done = await act(() => post('/workspace/time', { projectId: f.projectId, taskId: f.taskId || null, workDate: f.workDate, minutes, note: f.note, billable: f.billable }), `${t('Logged')} ${fmtMinutes(minutes ?? 0)}.`, onDone);
          if (done) onClose();
        }}
      >
        {!projectId && (
          <Field label={t('Project')}>
            <Select value={f.projectId} onChange={(e) => setF((p) => ({ ...p, projectId: e.target.value, taskId: '' }))} placeholder={t('Choose a project')} aria-label="Project" required>
              {(projects.data ?? []).filter((p) => p.status !== 'archived').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
        )}
        {!taskId && f.projectId && (
          <Field label={t('Task (optional)')}>
            <Select value={f.taskId} onChange={(e) => setF((p) => ({ ...p, taskId: e.target.value }))} placeholder={t('No task')} aria-label="Task">
              <option value="">{t('No task')}</option>
              {(tasks.data ?? []).map((tk) => <option key={tk.id} value={tk.id}>{tk.title}</option>)}
            </Select>
          </Field>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <DurationField value={f.duration} onChange={(v) => setF((p) => ({ ...p, duration: v }))} />
          <Field label={t('Day')}><DatePicker value={f.workDate} onChange={(e) => setF((p) => ({ ...p, workDate: e.target.value }))} max={todayISO()} required aria-label="Day" /></Field>
        </div>
        <Field label={t('What you did (optional)')}><input className="field" value={f.note} onChange={(e) => setF((p) => ({ ...p, note: e.target.value }))} maxLength={2000} /></Field>
        <label className="flex items-center gap-3 text-[14px]">
          <input type="checkbox" className="h-4 w-4 accent-[var(--gold-fill)]" checked={f.billable} onChange={(e) => setF((p) => ({ ...p, billable: e.target.checked }))} />
          {t('Billable to the client')}
        </label>
        <button className="btn btn-gold self-start" disabled={busy || !ok}>{t('Log time')}</button>
      </form>
    </Sheet>
  );
}

function EditTimeSheet({ entry, onClose, onDone }: { entry: TimeEntry; onClose: () => void; onDone: () => void }) {
  const { act, busy } = useAct();
  const [f, setF] = useState({ duration: fmtMinutes(entry.minutes), workDate: entry.workDate, note: entry.note, billable: entry.billable });
  const minutes = parseDuration(f.duration);
  return (
    <Sheet open onClose={onClose} label={t('Edit time')}>
      <SheetHead eyebrow={entry.projectName} title={t('Edit time')} onClose={onClose} />
      <form
        className="flex flex-col gap-5 p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          const done = await act(() => patch(`/workspace/time/${entry.id}`, { minutes, workDate: f.workDate, note: f.note, billable: f.billable }), t('Time updated.'), async () => { onDone(); await refreshTimer(); });
          if (done) onClose();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <DurationField value={f.duration} onChange={(v) => setF((p) => ({ ...p, duration: v }))} />
          <Field label={t('Day')}><DatePicker value={f.workDate} onChange={(e) => setF((p) => ({ ...p, workDate: e.target.value }))} max={todayISO()} required aria-label="Day" /></Field>
        </div>
        <Field label={t('What you did (optional)')}><input className="field" value={f.note} onChange={(e) => setF((p) => ({ ...p, note: e.target.value }))} maxLength={2000} /></Field>
        <label className="flex items-center gap-3 text-[14px]">
          <input type="checkbox" className="h-4 w-4 accent-[var(--gold-fill)]" checked={f.billable} onChange={(e) => setF((p) => ({ ...p, billable: e.target.checked }))} />
          {t('Billable to the client')}
        </label>
        <button className="btn btn-gold self-start" disabled={busy || !minutes || minutes > 1440}>{t('Save')}</button>
      </form>
    </Sheet>
  );
}
