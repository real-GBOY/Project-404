import { useMemo, useState } from 'react';
import { Icon, PageHead } from '../../components/ui';
import { ErrorNote, Loading, Panel, useLoad } from '../kit';
import { fmtDate, fromISODate, monthNames, toISODate, todayISO, useLang, weekStart, weekdayNames } from '../../lib/i18n';
import { t } from '../../lib/translate';

/*
 * The calendar: milestones, task deadlines and project dates in a month, as the signed-in person may see them (the
 * server reads everything under their row-level security; clients never see tasks). Click a day for its agenda,
 * click an item to open it.
 */
type Kind = 'milestone' | 'task' | 'project_start' | 'project_due';
type CalEvent = { id: string; kind: Kind; date: string; title: string; projectId: string; projectName: string; done: boolean; status?: string; link: string };

const KIND: Record<Kind, { label: string; dot: string; chip: string }> = {
  milestone: { label: 'Milestone', dot: 'bg-gold', chip: 'border-[rgba(220,167,51,.45)] bg-[rgba(220,167,51,.12)] text-cream' },
  task: { label: 'Task deadline', dot: 'bg-cream', chip: 'border-[var(--line-strong)] bg-[rgba(244,241,232,.06)] text-copy' },
  project_start: { label: 'Project starts', dot: 'border border-gold bg-transparent', chip: 'border-[var(--line)] text-muted' },
  project_due: { label: 'Project due', dot: 'rotate-45 rounded-none bg-gold', chip: 'border-[rgba(220,167,51,.3)] text-gold' },
};

export function CalendarPage({ client = false }: { client?: boolean }) {
  const lang = useLang();
  const [month, setMonth] = useState(() => { const d = new Date(); return [d.getFullYear(), d.getMonth()] as [number, number]; });
  const [selected, setSelected] = useState(todayISO());
  const [show, setShow] = useState<Record<'milestones' | 'tasks' | 'projects', boolean>>({ milestones: true, tasks: !client, projects: true });
  const first = weekStart(lang);

  const [y, m] = month;
  const lead = (new Date(y, m, 1).getDay() - first + 7) % 7;
  const cells = useMemo(() => Array.from({ length: 42 }, (_, i) => toISODate(new Date(y, m, 1 - lead + i))), [y, m, lead]);
  const { data, error, loading, reload } = useLoad<CalEvent[]>(`/workspace/calendar?from=${cells[0]}&to=${cells[41]}`);

  const visible = (e: CalEvent) => (e.kind === 'milestone' ? show.milestones : e.kind === 'task' ? show.tasks : show.projects);
  const byDay = useMemo(() => {
    const map = new Map<string, CalEvent[]>();
    for (const e of data ?? []) if (visible(e)) map.set(e.date, [...(map.get(e.date) ?? []), e]);
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, show]);

  const go = (delta: number) => setMonth(([yy, mm]) => { const d = new Date(yy, mm + delta, 1); return [d.getFullYear(), d.getMonth()]; });
  const toToday = () => { const d = new Date(); setMonth([d.getFullYear(), d.getMonth()]); setSelected(todayISO()); };
  const today = todayISO();
  const rtl = lang === 'ar';
  const dayEvents = byDay.get(selected) ?? [];
  const upcoming = (data ?? []).filter((e) => visible(e) && e.date >= today && !e.done).slice(0, 8);

  return (
    <>
      <PageHead eyebrow={client ? t('Your project dates') : t('Milestones, deadlines and project dates')} title={t('Calendar')}>
        <div className="flex items-center gap-2">
          <button className="btn btn-line !min-h-[38px] !px-3" aria-label={t('Previous month')} onClick={() => go(-1)}><Icon name={rtl ? 'arrow' : 'back'} size={15} /></button>
          <button className="btn btn-line !min-h-[38px]" onClick={toToday}>{t('Today')}</button>
          <button className="btn btn-line !min-h-[38px] !px-3" aria-label={t('Next month')} onClick={() => go(1)}><Icon name={rtl ? 'back' : 'arrow'} size={15} /></button>
        </div>
      </PageHead>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="h3" aria-live="polite">{monthNames(lang)[m]} <span className="text-gold">{y}</span></h2>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('Show on the calendar')}>
          <button className="chip" aria-pressed={show.milestones} onClick={() => setShow((s) => ({ ...s, milestones: !s.milestones }))}><Dot kind="milestone" /> {t('Milestones')}</button>
          {!client && <button className="chip" aria-pressed={show.tasks} onClick={() => setShow((s) => ({ ...s, tasks: !s.tasks }))}><Dot kind="task" /> {t('Task deadlines')}</button>}
          <button className="chip" aria-pressed={show.projects} onClick={() => setShow((s) => ({ ...s, projects: !s.projects }))}><Dot kind="project_due" /> {t('Project dates')}</button>
        </div>
      </div>

      {error && !data ? <ErrorNote message={error} retry={reload} /> : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="overflow-hidden rounded-[10px] border border-[var(--line)] bg-bg">
            <div className="grid grid-cols-7 border-b border-[var(--line)]" aria-hidden="true">
              {weekdayNames(first, lang).map((w, i) => <span key={i} className="lab py-2.5 text-center !text-[10.5px]">{w}</span>)}
            </div>
            <div role="grid" aria-label={`${monthNames(lang)[m]} ${y}`} className={`grid grid-cols-7 ${loading && !data ? 'opacity-50' : ''}`}>
              {cells.map((iso) => {
                const inMonth = fromISODate(iso).getMonth() === m;
                const events = byDay.get(iso) ?? [];
                const isSel = iso === selected;
                return (
                  <button
                    key={iso}
                    role="gridcell"
                    aria-selected={isSel}
                    aria-current={iso === today ? 'date' : undefined}
                    aria-label={`${fmtDate(iso, { weekday: 'long', day: 'numeric', month: 'long' }, lang)}${events.length ? `, ${events.length} ${t(events.length === 1 ? 'item' : 'items')}` : ''}`}
                    onClick={() => setSelected(iso)}
                    className={`flex min-h-[92px] flex-col gap-1 border-b border-e border-[var(--line)] p-1.5 text-start transition-colors md:min-h-[112px] md:p-2 ${isSel ? 'bg-[rgba(220,167,51,.07)]' : 'hover:bg-[rgba(244,241,232,.03)]'} ${inMonth ? '' : 'opacity-40'}`}
                  >
                    <span className={`grid h-6 w-6 place-items-center rounded-full text-[12.5px] tabular-nums ${iso === today ? 'bg-gold font-semibold text-[#141414]' : isSel ? 'text-gold' : 'text-copy'}`}>{fromISODate(iso).getDate()}</span>
                    {events.slice(0, 3).map((e) => (
                      <span key={e.id} className={`hidden truncate rounded-[5px] border px-1.5 py-[2px] text-[11px] leading-tight md:block ${KIND[e.kind].chip} ${e.done ? 'line-through opacity-60' : ''}`} title={`${t(KIND[e.kind].label)}: ${e.title} · ${e.projectName}`}>
                        {e.title}
                      </span>
                    ))}
                    {events.length > 0 && (
                      <span className="flex items-center gap-1 md:hidden" aria-hidden="true">{events.slice(0, 4).map((e) => <Dot key={e.id} kind={e.kind} />)}</span>
                    )}
                    {events.length > 3 && <span className="hidden text-[11px] text-muted md:block">+{events.length - 3} {t('more')}</span>}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-6">
            <Panel title={fmtDate(selected, { weekday: 'long', day: 'numeric', month: 'long' }, lang)}>
              {loading && !data ? <Loading what={t('Loading the calendar')} /> : !dayEvents.length ? <p className="copy !text-[14px]">{t('Nothing on this day.')}</p> : <EventList events={dayEvents} />}
            </Panel>
            <Panel title={t('Coming up')}>
              {!upcoming.length ? <p className="copy !text-[14px]">{t('Nothing coming up this month.')}</p> : <EventList events={upcoming} withDate />}
            </Panel>
          </div>
        </div>
      )}
    </>
  );
}

function EventList({ events, withDate = false }: { events: CalEvent[]; withDate?: boolean }) {
  const lang = useLang();
  return (
    <ul className="flex flex-col">
      {events.map((e) => (
        <li key={e.id} className="border-b border-[var(--line)] last:border-0">
          <a href={e.link} className="flex items-start gap-3 py-2.5 hover:text-gold">
            <span className="mt-1.5"><Dot kind={e.kind} /></span>
            <span className="min-w-0 flex-1">
              <span className={`block truncate text-[14px] ${e.done ? 'text-muted line-through' : ''}`}>{e.title}</span>
              <span className="block truncate text-[12px] text-muted">{t(KIND[e.kind].label)} · {e.projectName}{withDate ? ` · ${fmtDate(e.date, { day: 'numeric', month: 'short' }, lang)}` : ''}</span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

function Dot({ kind }: { kind: Kind }) {
  return <span className={`inline-block h-2 w-2 shrink-0 rounded-full ring-1 ring-[rgba(20,20,20,.55)] ${KIND[kind].dot}`} aria-hidden="true" />;
}
