import { useMemo, useState } from 'react';
import { Empty, Icon, PageHead, Sheet, SheetHead } from '../../components/ui';
import { Select } from '../../components/Select';
import { DatePicker } from '../../components/DatePicker';
import { ErrorNote, Field, Loading, Panel, StatusPill, del, patch, post, useAct, useLoad } from '../kit';
import { useInternal } from '../context';
import { fmtDate, fmtMoney, todayISO, toISODate, useLang } from '../../lib/i18n';
import { t } from '../../lib/translate';
import { fmtMinutes } from '../../lib/time';
import type { Company, ProjectSummary } from '../../lib/types';

/*
 * Invoices. Admins create drafts for a client company, add lines by hand or bill tracked time, then send (which gives
 * the number and tells the client), mark paid, or void. Clients see their company's invoices once sent, and can print
 * or save them as PDF. Totals, numbering and what may change are decided by the server and its database.
 */
type InvoiceStatus = 'draft' | 'sent' | 'paid' | 'void';
type InvoiceSummary = { id: string; companyId: string; companyName: string; projectId: string | null; projectName: string | null; number: string | null; status: InvoiceStatus; currency: string; issueDate: string; dueDate: string; subtotal: number; taxAmount: number; total: number; overdue: boolean };
type InvoiceLine = { id: string; description: string; quantity: number; unitPrice: number; amount: number; billedMinutes: number };
type InvoiceDetail = InvoiceSummary & { notes: string; taxRate: number; companyEmail: string; companyWebsite: string; createdByName: string; items: InvoiceLine[] };
type BillableEntry = { id: string; projectName: string; taskTitle: string | null; userName: string; workDate: string; minutes: number; note: string };

const STATUS_LABEL: Record<InvoiceStatus, string> = { draft: 'Draft', sent: 'Sent', paid: 'Paid', void: 'Void' };

export function InvoiceList() {
  const { ctx, can } = useInternal();
  const lang = useLang();
  const client = ctx.role === 'client';
  const manage = can('manage:invoice');
  const [status, setStatus] = useState<InvoiceStatus | ''>('');
  const [creating, setCreating] = useState(false);
  const { data, error, loading, reload } = useLoad<InvoiceSummary[]>(`/workspace/invoices${status ? `?status=${status}` : ''}`);
  const outstanding = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of data ?? []) if (i.status === 'sent') m.set(i.currency, (m.get(i.currency) ?? 0) + i.total);
    return [...m.entries()];
  }, [data]);

  return (
    <>
      <PageHead eyebrow={client ? t('From AURIC') : t('Billing')} title={t('Invoices')}>
        {manage && <button className="btn btn-gold" onClick={() => setCreating(true)}><Icon name="plus" size={15} /> {t('New invoice')}</button>}
      </PageHead>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('Filter by status')}>
          {(['', ...(client ? [] : ['draft']), 'sent', 'paid', 'void'] as Array<InvoiceStatus | ''>).map((s) => (
            <button key={s || 'all'} className="chip" aria-pressed={status === s} onClick={() => setStatus(s)}>{s ? t(STATUS_LABEL[s]) : t('All')}</button>
          ))}
        </div>
        {outstanding.length > 0 && (
          <span className="ms-auto text-[13px] text-muted">{t('Outstanding')}: <span className="text-gold">{outstanding.map(([c, v]) => fmtMoney(v, c, lang)).join(' · ')}</span></span>
        )}
      </div>
      {loading && !data ? <Loading what={t('Loading invoices')} /> : error && !data ? <ErrorNote message={error} retry={reload} /> : !data?.length ? (
        <Empty>{client ? t('No invoices yet.') : t('No invoices yet. Create one, then bill tracked time or add lines.')}</Empty>
      ) : (
        <Panel>
          <ul className="flex flex-col">
            {data.map((i) => (
              <li key={i.id} className="border-b border-[var(--line)] last:border-0">
                <a href={`#/invoices/${i.id}`} className="flex flex-wrap items-center gap-3 py-3.5 hover:text-gold">
                  <span className="w-[120px] shrink-0 font-mono text-[13px]">{i.number ?? t('Draft')}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14.5px]">{client ? (i.projectName ?? t('Invoice')) : i.companyName}</span>
                    <span className="block truncate text-[12px] text-muted">{client ? '' : i.projectName ? `${i.projectName} · ` : ''}{t('Due')} {fmtDate(i.dueDate, undefined, lang)}</span>
                  </span>
                  <span className="font-mono text-[14px] tabular-nums">{fmtMoney(i.total, i.currency, lang)}</span>
                  <StatusPill value={i.overdue ? 'overdue' : i.status} text={i.overdue ? t('Overdue') : t(STATUS_LABEL[i.status])} />
                </a>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {creating && <NewInvoiceSheet onClose={() => setCreating(false)} />}
    </>
  );
}

function NewInvoiceSheet({ onClose }: { onClose: () => void }) {
  const { act, busy } = useAct();
  const companies = useLoad<Company[]>('/workspace/companies');
  const projects = useLoad<ProjectSummary[]>('/workspace/projects');
  const due = new Date();
  due.setDate(due.getDate() + 14);
  const [f, setF] = useState({ companyId: '', projectId: '', currency: 'EGP', taxRate: '14', issueDate: todayISO(), dueDate: toISODate(due), notes: '' });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const company = (companies.data ?? []).find((c) => c.id === f.companyId);
  const companyProjects = (projects.data ?? []).filter((p) => company && p.companyName === company.name);
  return (
    <Sheet open onClose={onClose} label={t('New invoice')}>
      <SheetHead eyebrow={t('Invoices')} title={t('New invoice')} onClose={onClose} />
      <form
        className="flex flex-col gap-5 p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          let id = '';
          const ok = await act(async () => {
            const r = (await post('/workspace/invoices', { companyId: f.companyId, projectId: f.projectId || null, currency: f.currency, taxRate: Number(f.taxRate), issueDate: f.issueDate, dueDate: f.dueDate, notes: f.notes })) as { id: string };
            id = r.id;
          }, t('Draft invoice created.'));
          if (ok) window.location.hash = `#/invoices/${id}`;
        }}
      >
        <Field label={t('Company')}>
          <Select value={f.companyId} onChange={(e) => setF((p) => ({ ...p, companyId: e.target.value, projectId: '' }))} placeholder={t('Choose a company')} aria-label="Company" required>
            {(companies.data ?? []).filter((c) => c.status !== 'archived').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label={t('Project (optional)')}>
          <Select value={f.projectId} onChange={set('projectId')} placeholder={t('Any project of this company')} aria-label="Project" disabled={!f.companyId}>
            <option value="">{t('Any project of this company')}</option>
            {companyProjects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('Currency')}>
            <Select value={f.currency} onChange={set('currency')} aria-label="Currency">
              {['EGP', 'USD', 'EUR', 'SAR', 'AED'].map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
          </Field>
          <Field label={t('Tax (VAT) %')}><input className="field" type="number" min={0} max={100} step="0.01" value={f.taxRate} onChange={set('taxRate')} required /></Field>
          <Field label={t('Issue date')}><DatePicker value={f.issueDate} onChange={set('issueDate')} required aria-label="Issue date" /></Field>
          <Field label={t('Due date')}><DatePicker value={f.dueDate} onChange={set('dueDate')} min={f.issueDate} required aria-label="Due date" /></Field>
        </div>
        <Field label={t('Notes on the invoice (optional)')} hint={t('Payment details, PO number, thank-you note. The client sees this.')}>
          <textarea className="field min-h-[90px]" value={f.notes} onChange={set('notes')} maxLength={4000} />
        </Field>
        <button className="btn btn-gold self-start" disabled={busy || !f.companyId}>{t('Create draft')}</button>
      </form>
    </Sheet>
  );
}

export function InvoicePage({ id }: { id: string }) {
  const { can } = useInternal();
  const lang = useLang();
  const manage = can('manage:invoice');
  const { data: inv, error, loading, reload } = useLoad<InvoiceDetail>(`/workspace/invoices/${id}`);
  const { act, busy } = useAct();
  const [billing, setBilling] = useState(false);
  const [editingDetails, setEditingDetails] = useState(false);

  if (loading && !inv) return <Loading what={t('Loading invoice')} />;
  if (error || !inv) return <ErrorNote message={error ?? t('Invoice not found.')} retry={reload} />;
  const draft = inv.status === 'draft' && manage;
  const money = (n: number) => fmtMoney(n, inv.currency, lang);

  return (
    <>
      <a href="#/invoices" className="lab mb-5 inline-flex items-center gap-2 hover:!text-gold print:hidden"><Icon name="back" size={14} /> {t('Invoices')}</a>
      <div className="mb-6 flex flex-wrap items-center gap-2 print:hidden">
        <StatusPill value={inv.overdue ? 'overdue' : inv.status} text={inv.overdue ? t('Overdue') : t(STATUS_LABEL[inv.status])} />
        <span className="flex-1" />
        <button className="btn btn-line" onClick={() => window.print()}><Icon name="download" size={15} /> {t('Print / PDF')}</button>
        {draft && (
          <>
            <button className="btn btn-line" onClick={() => setEditingDetails(true)}><Icon name="edit" size={15} /> {t('Details')}</button>
            <button className="btn btn-line" onClick={() => setBilling(true)}><Icon name="clock" size={15} /> {t('Bill tracked time')}</button>
            <button className="btn btn-gold" disabled={busy || !inv.items.length} onClick={() => { if (window.confirm(t('Send this invoice to the client? It gets its number and can no longer be changed.'))) void act(() => post(`/workspace/invoices/${id}/send`), t('Invoice sent.'), reload); }}>{t('Send to client')}</button>
          </>
        )}
        {manage && inv.status === 'sent' && <button className="btn btn-gold" disabled={busy} onClick={() => void act(() => post(`/workspace/invoices/${id}/paid`), t('Marked paid.'), reload)}>{t('Mark paid')}</button>}
        {manage && (inv.status === 'draft' || inv.status === 'sent') && (
          <button className="btn btn-ghost" disabled={busy} onClick={() => {
            if (inv.status === 'draft') { if (window.confirm(t('Delete this draft? Its tracked time becomes billable again.'))) void act(() => del(`/workspace/invoices/${id}`), t('Draft deleted.'), () => { window.location.hash = '#/invoices'; }); }
            else if (window.confirm(t('Void this invoice? It stays on record, and its tracked time becomes billable again.'))) void act(() => post(`/workspace/invoices/${id}/void`), t('Invoice voided.'), reload);
          }}>{inv.status === 'draft' ? t('Delete draft') : t('Void')}</button>
        )}
      </div>

      {/* The invoice itself (also what prints). */}
      <article className="invoice-sheet rounded-[10px] border border-[var(--line)] bg-bg p-6 md:p-10">
        <header className="mb-10 flex flex-wrap items-start justify-between gap-6">
          <div>
            <div className="font-display text-[26px] font-bold tracking-tight">AURIC<span className="text-gold">.</span></div>
            <div className="mt-1 text-[12.5px] text-muted">Creative &amp; Tech Agency · Cairo, Egypt · hello@auric404.me</div>
          </div>
          <div className="text-end">
            <div className="lab !text-gold">{t('Invoice')}</div>
            <div className="mt-1 font-mono text-[18px]">{inv.number ?? t('Draft')}</div>
          </div>
        </header>
        <div className="mb-10 grid gap-6 sm:grid-cols-3">
          <div>
            <div className="lab mb-1.5">{t('Billed to')}</div>
            <div className="text-[15px] font-medium">{inv.companyName}</div>
            {inv.companyEmail && <div className="text-[13px] text-muted">{inv.companyEmail}</div>}
            {inv.projectName && <div className="text-[13px] text-muted">{t('Project')}: {inv.projectName}</div>}
          </div>
          <div>
            <div className="lab mb-1.5">{t('Issued')}</div>
            <div className="text-[14px]">{fmtDate(inv.issueDate, undefined, lang)}</div>
          </div>
          <div>
            <div className="lab mb-1.5">{t('Due')}</div>
            <div className={`text-[14px] ${inv.overdue ? 'text-gold' : ''}`}>{fmtDate(inv.dueDate, undefined, lang)}</div>
          </div>
        </div>

        <table className="w-full text-[14px]">
          <thead>
            <tr className="border-b border-[var(--line-strong)] text-start">
              <th className="lab pb-2 text-start font-normal">{t('Description')}</th>
              <th className="lab w-[90px] pb-2 text-end font-normal">{t('Qty')}</th>
              <th className="lab w-[130px] pb-2 text-end font-normal">{t('Unit price')}</th>
              <th className="lab w-[140px] pb-2 text-end font-normal">{t('Amount')}</th>
              {draft && <th className="w-[44px] print:hidden" />}
            </tr>
          </thead>
          <tbody>
            {inv.items.map((it) => <LineRow key={it.id} invoiceId={id} line={it} draft={draft} money={money} onChanged={reload} />)}
            {!inv.items.length && (
              <tr><td colSpan={5} className="py-6 text-center text-[13.5px] text-muted">{draft ? t('No lines yet. Add one below, or bill tracked time.') : '—'}</td></tr>
            )}
          </tbody>
        </table>
        {draft && <AddLine invoiceId={id} onAdded={reload} />}

        <div className="ms-auto mt-8 w-full max-w-[320px] text-[14px]">
          <div className="flex justify-between py-1.5"><span className="text-muted">{t('Subtotal')}</span><span className="font-mono tabular-nums">{money(inv.subtotal)}</span></div>
          <div className="flex justify-between py-1.5"><span className="text-muted">{t('VAT')} ({inv.taxRate}%)</span><span className="font-mono tabular-nums">{money(inv.taxAmount)}</span></div>
          <div className="mt-1 flex justify-between border-t border-[var(--line-strong)] pt-3 text-[17px] font-semibold"><span>{t('Total')}</span><span className="font-mono tabular-nums text-gold">{money(inv.total)}</span></div>
        </div>
        {inv.notes && <p className="mt-10 whitespace-pre-wrap border-t border-[var(--line)] pt-5 text-[13.5px] leading-[1.6] text-copy">{inv.notes}</p>}
        {inv.status === 'void' && <p className="mt-6 font-mono text-[12px] uppercase tracking-[0.12em] text-gold">{t('Void: this invoice was cancelled.')}</p>}
        {inv.status === 'paid' && <p className="mt-6 font-mono text-[12px] uppercase tracking-[0.12em] text-gold">{t('Paid. Thank you.')}</p>}
      </article>

      {billing && <BillTimeSheet invoice={inv} onClose={() => setBilling(false)} onDone={reload} />}
      {editingDetails && <InvoiceDetailsSheet invoice={inv} onClose={() => setEditingDetails(false)} onDone={reload} />}
    </>
  );
}

function LineRow({ invoiceId, line, draft, money, onChanged }: { invoiceId: string; line: InvoiceLine; draft: boolean; money: (n: number) => string; onChanged: () => void }) {
  const { act, busy } = useAct();
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState({ description: line.description, quantity: String(line.quantity), unitPrice: String(line.unitPrice) });
  if (edit) {
    return (
      <tr className="border-b border-[var(--line)]">
        <td className="py-2 pe-2"><input className="field !min-h-[36px]" value={f.description} onChange={(e) => setF((p) => ({ ...p, description: e.target.value }))} aria-label={t('Description')} /></td>
        <td className="py-2 pe-2"><input className="field !min-h-[36px] text-end" type="number" min={0.01} step="0.01" value={f.quantity} disabled={line.billedMinutes > 0} onChange={(e) => setF((p) => ({ ...p, quantity: e.target.value }))} aria-label={t('Qty')} /></td>
        <td className="py-2 pe-2"><input className="field !min-h-[36px] text-end" type="number" min={0} step="0.01" value={f.unitPrice} onChange={(e) => setF((p) => ({ ...p, unitPrice: e.target.value }))} aria-label={t('Unit price')} /></td>
        <td className="py-2 text-end" colSpan={2}>
          <button className="btn btn-gold !min-h-[34px] !px-3 text-[12.5px]" disabled={busy || !f.description.trim()} onClick={() => void act(() => patch(`/workspace/invoices/${invoiceId}/items/${line.id}`, { description: f.description, ...(line.billedMinutes ? {} : { quantity: Number(f.quantity) }), unitPrice: Number(f.unitPrice) }), t('Line updated.'), () => { setEdit(false); onChanged(); })}>{t('Save')}</button>
        </td>
      </tr>
    );
  }
  return (
    <tr className="border-b border-[var(--line)]">
      <td className="py-3 pe-3">
        {line.description}
        {line.billedMinutes > 0 && <span className="block text-[11.5px] text-muted">{t('Tracked time')}: {fmtMinutes(line.billedMinutes)}</span>}
      </td>
      <td className="py-3 text-end font-mono tabular-nums">{line.quantity}</td>
      <td className="py-3 text-end font-mono tabular-nums">{money(line.unitPrice)}</td>
      <td className="py-3 text-end font-mono tabular-nums">{money(line.amount)}</td>
      {draft && (
        <td className="py-3 text-end print:hidden">
          <span className="inline-flex">
            <button className="grid h-8 w-8 place-items-center rounded-full text-muted hover:text-gold" aria-label={`${t('Edit')} ${line.description}`} onClick={() => setEdit(true)}><Icon name="edit" size={13} /></button>
            <button className="grid h-8 w-8 place-items-center rounded-full text-muted hover:text-gold" aria-label={`${t('Remove')} ${line.description}`} disabled={busy} onClick={() => void act(() => del(`/workspace/invoices/${invoiceId}/items/${line.id}`), line.billedMinutes ? t('Line removed. Its time is billable again.') : t('Line removed.'), onChanged)}><Icon name="close" size={13} /></button>
          </span>
        </td>
      )}
    </tr>
  );
}

function AddLine({ invoiceId, onAdded }: { invoiceId: string; onAdded: () => void }) {
  const { act, busy } = useAct();
  const [f, setF] = useState({ description: '', quantity: '1', unitPrice: '' });
  return (
    <form
      className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_90px_130px_auto] print:hidden"
      onSubmit={async (e) => {
        e.preventDefault();
        await act(() => post(`/workspace/invoices/${invoiceId}/items`, { description: f.description, quantity: Number(f.quantity), unitPrice: Number(f.unitPrice) }), t('Line added.'), () => { setF({ description: '', quantity: '1', unitPrice: '' }); onAdded(); });
      }}
    >
      <input className="field !min-h-[38px]" placeholder={t('Description, e.g. Brand identity design')} value={f.description} onChange={(e) => setF((p) => ({ ...p, description: e.target.value }))} aria-label={t('New line description')} maxLength={500} />
      <input className="field !min-h-[38px] text-end" type="number" min={0.01} step="0.01" value={f.quantity} onChange={(e) => setF((p) => ({ ...p, quantity: e.target.value }))} aria-label={t('New line quantity')} />
      <input className="field !min-h-[38px] text-end" type="number" min={0} step="0.01" placeholder="0.00" value={f.unitPrice} onChange={(e) => setF((p) => ({ ...p, unitPrice: e.target.value }))} aria-label={t('New line unit price')} />
      <button className="btn btn-line !min-h-[38px]" disabled={busy || !f.description.trim() || !f.unitPrice || Number(f.quantity) <= 0}><Icon name="plus" size={14} /> {t('Add line')}</button>
    </form>
  );
}

function BillTimeSheet({ invoice, onClose, onDone }: { invoice: InvoiceDetail; onClose: () => void; onDone: () => void }) {
  const { act, busy } = useAct();
  const lang = useLang();
  const { data, loading } = useLoad<BillableEntry[]>(`/workspace/invoices/${invoice.id}/billable-time`);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [rate, setRate] = useState('');
  const chosen = picked ?? new Set((data ?? []).map((e) => e.id));
  const minutes = (data ?? []).filter((e) => chosen.has(e.id)).reduce((n, e) => n + e.minutes, 0);
  const toggle = (id: string) => { const n = new Set(chosen); if (n.has(id)) n.delete(id); else n.add(id); setPicked(n); };
  return (
    <Sheet open onClose={onClose} label={t('Bill tracked time')} wide>
      <SheetHead eyebrow={invoice.companyName} title={t('Bill tracked time')} onClose={onClose} />
      <div className="flex flex-col gap-5 p-6">
        <p className="copy !text-[14px]">{t('Unbilled, billable time on this company’s projects. It becomes one line per task, and the time is locked once billed.')}</p>
        {loading && !data ? <Loading what={t('Loading time')} /> : !data?.length ? <Empty>{t('No unbilled time for this company.')}</Empty> : (
          <ul className="flex max-h-[46vh] flex-col overflow-y-auto rounded-[8px] border border-[var(--line)]">
            {data.map((e) => (
              <li key={e.id} className="border-b border-[var(--line)] last:border-0">
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-[rgba(244,241,232,.03)]">
                  <input type="checkbox" className="h-4 w-4 accent-[#DCA733]" checked={chosen.has(e.id)} onChange={() => toggle(e.id)} />
                  <span className="w-[64px] shrink-0 font-mono text-[13px]">{fmtMinutes(e.minutes)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px]">{e.taskTitle ?? e.projectName}{e.note ? ` · ${e.note}` : ''}</span>
                    <span className="block truncate text-[11.5px] text-muted">{e.userName} · {fmtDate(e.workDate, { day: 'numeric', month: 'short' }, lang)} · {e.projectName}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`${t('Hourly rate')} (${invoice.currency})`}><input className="field" type="number" min={0} step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} required /></Field>
          <div className="flex flex-col justify-end pb-1 text-[14px]">
            <span className="text-muted">{fmtMinutes(minutes)} {t('selected')}</span>
            <span className="font-mono text-gold">{rate ? fmtMoney((minutes / 60) * Number(rate), invoice.currency, lang) : '—'}</span>
          </div>
        </div>
        <button
          className="btn btn-gold self-start"
          disabled={busy || !chosen.size || rate === '' || Number(rate) < 0}
          onClick={async () => {
            const ok = await act(() => post(`/workspace/invoices/${invoice.id}/bill-time`, { entryIds: [...chosen], hourlyRate: Number(rate) }), t('Time added to the invoice.'), onDone);
            if (ok) onClose();
          }}
        >
          {t('Add to invoice')}
        </button>
      </div>
    </Sheet>
  );
}

function InvoiceDetailsSheet({ invoice, onClose, onDone }: { invoice: InvoiceDetail; onClose: () => void; onDone: () => void }) {
  const { act, busy } = useAct();
  const [f, setF] = useState({ currency: invoice.currency, taxRate: String(invoice.taxRate), issueDate: invoice.issueDate, dueDate: invoice.dueDate, notes: invoice.notes });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  return (
    <Sheet open onClose={onClose} label={t('Invoice details')}>
      <SheetHead eyebrow={invoice.companyName} title={t('Invoice details')} onClose={onClose} />
      <form
        className="flex flex-col gap-5 p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await act(() => patch(`/workspace/invoices/${invoice.id}`, { currency: f.currency, taxRate: Number(f.taxRate), issueDate: f.issueDate, dueDate: f.dueDate, notes: f.notes }), t('Invoice updated.'), onDone);
          if (ok) onClose();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('Currency')}>
            <Select value={f.currency} onChange={set('currency')} aria-label="Currency">
              {['EGP', 'USD', 'EUR', 'SAR', 'AED'].map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
          </Field>
          <Field label={t('Tax (VAT) %')}><input className="field" type="number" min={0} max={100} step="0.01" value={f.taxRate} onChange={set('taxRate')} required /></Field>
          <Field label={t('Issue date')}><DatePicker value={f.issueDate} onChange={set('issueDate')} required aria-label="Issue date" /></Field>
          <Field label={t('Due date')}><DatePicker value={f.dueDate} onChange={set('dueDate')} min={f.issueDate} required aria-label="Due date" /></Field>
        </div>
        <Field label={t('Notes on the invoice (optional)')}><textarea className="field min-h-[90px]" value={f.notes} onChange={set('notes')} maxLength={4000} /></Field>
        <button className="btn btn-gold self-start" disabled={busy}>{t('Save')}</button>
      </form>
    </Sheet>
  );
}
