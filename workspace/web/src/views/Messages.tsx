import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { CLIENT, PEOPLE, type Thread } from '../lib/data';
import { when } from '../lib/format';
import { projectById, useStore, useThreads } from '../lib/store';
import { Avatar, EASE, Icon, PageHead } from '../components/ui';

/** One conversation with a composer. Used here and in a project's Conversation tab. */
export function ThreadView({ thread, compact = false }: { thread: Thread; compact?: boolean }) {
  const { dispatch } = useStore();
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const count = thread.messages.length;

  useEffect(() => {
    if (!compact) end.current?.scrollIntoView({ block: 'nearest' });
  }, [count, compact]);

  const send = () => {
    const t = text.trim();
    if (!t) return;
    dispatch({ type: 'message', threadId: thread.id, text: t });
    setText('');
  };

  const people = Array.from(new Set(thread.messages.map((m) => m.from).filter((f) => f !== CLIENT.user.id)));

  return (
    <div className={`flex flex-col ${compact ? 'max-w-[820px]' : 'h-full'}`}>
      {!compact && (
        <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-5 py-4 md:px-6">
          <div className="min-w-0">
            <div className="h3 truncate">{thread.title}</div>
            <div className="truncate text-[12.5px] text-muted">{people.map((p) => PEOPLE[p].name.split(' ')[0]).join(', ')} and you</div>
          </div>
          {thread.projectId && (
            <a href={`#/projects/${thread.projectId}`} className="btn btn-line !min-h-[34px] text-[13px]">
              Project
            </a>
          )}
        </div>
      )}

      <div className={`thin-scroll flex flex-col gap-6 ${compact ? 'pb-6' : 'flex-1 overflow-y-auto px-5 py-6 md:px-6'}`}>
        <AnimatePresence initial={false}>
          {thread.messages.map((m, i) => {
            const me = m.from === CLIENT.user.id;
            return (
              <motion.div key={i} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE }} className={`flex gap-3 ${me ? 'flex-row-reverse' : ''}`}>
                <Avatar id={m.from} size={30} />
                <div className={`flex max-w-[78%] flex-col gap-[6px] ${me ? 'items-end' : ''}`}>
                  <span className="flex items-baseline gap-2 text-[12.5px]">
                    <span className="font-medium text-cream">{me ? 'You' : PEOPLE[m.from].name}</span>
                    {!me && <span className="text-muted">{PEOPLE[m.from].role}</span>}
                    <span className="text-muted">· {when(m.at)}</span>
                  </span>
                  <p className={`rounded-[6px] px-4 py-3 text-[14.5px] leading-[1.5] ${me ? 'bg-cream text-[#141414]' : 'border border-[var(--line)] bg-bg text-cream'}`}>{m.text}</p>
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
        <div ref={end} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className={`flex items-end gap-2 ${compact ? 'border-t border-[var(--line)] pt-5' : 'border-t border-[var(--line)] p-4 md:px-6'}`}
      >
        <label className="sr-only" htmlFor={`msg-${thread.id}`}>
          Message
        </label>
        <textarea
          id={`msg-${thread.id}`}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          placeholder={thread.projectId ? `Write to the ${thread.title} team…` : 'Write to AURIC support…'}
          className="field max-h-40 min-h-[44px] flex-1 resize-none"
        />
        <button type="submit" disabled={!text.trim()} className="btn btn-gold !h-[44px] !px-4" aria-label="Send">
          <Icon name="send" size={16} />
        </button>
      </form>
      <p className="lab mt-3 !normal-case !tracking-normal !text-[11.5px] md:px-6" style={compact ? { padding: 0 } : undefined}>
        Your message goes to everyone on this project, at AURIC and at your company.
      </p>
    </div>
  );
}

export default function Messages({ id }: { id?: string }) {
  const threads = useThreads();
  const [q, setQ] = useState('');
  const list = threads.filter((t) => (t.title + t.messages.map((m) => m.text).join(' ')).toLowerCase().includes(q.toLowerCase()));
  const open = threads.find((t) => t.id === id);

  return (
    <>
      <div className={open ? 'hidden lg:block' : ''}>
        <PageHead eyebrow="Messages" title="Every conversation, with its project." />
      </div>

      <div className="grid gap-6 lg:h-[calc(100vh-290px)] lg:min-h-[520px] lg:grid-cols-[340px_minmax(0,1fr)]">
        {/* Thread list: always on desktop, only when no thread is open on smaller screens */}
        <div className={`panel flex flex-col overflow-hidden ${open ? 'hidden lg:flex' : ''}`}>
          <div className="border-b border-[var(--line)] p-3">
            <label className="relative block">
              <span className="sr-only">Search messages</span>
              <Icon name="search" size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search messages" className="field !min-h-[40px] pl-9 text-[14px]" />
            </label>
          </div>
          <ul className="thin-scroll flex-1 overflow-y-auto">
            {list.map((t) => {
              const last = t.messages[t.messages.length - 1] ?? { from: '', at: '', text: 'No messages yet.' };
              const on = t.id === id;
              const project = t.projectId ? projectById(t.projectId) : null;
              return (
                <li key={t.id} className="border-b border-[var(--line)]">
                  <a href={`#/messages/${t.id}`} aria-current={on ? 'true' : undefined} className={`relative flex gap-3 px-4 py-4 transition-colors ${on ? 'bg-surface' : 'hover:bg-surface'}`}>
                    {on && <span className="absolute inset-y-0 left-0 w-[2px] bg-gold" />}
                    {t.projectId && last.from ? (
                      <Avatar id={last.from} size={34} />
                    ) : (
                      <span className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-full border border-gold text-gold">
                        <Icon name="support" size={16} />
                      </span>
                    )}
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[14.5px] font-medium">{t.title}</span>
                        <span className="shrink-0 text-[11.5px] text-muted">{last.at ? when(last.at) : ''}</span>
                      </span>
                      <span className="lab !text-[9.5px]">{project ? project.category : 'Not tied to a project'}</span>
                      <span className="line-clamp-2 text-[13px] leading-[1.45] text-muted">
                        {last.from === CLIENT.user.id ? 'You: ' : last.from ? `${PEOPLE[last.from].name.split(' ')[0]}: ` : ''}
                        {last.text}
                      </span>
                    </span>
                  </a>
                </li>
              );
            })}
            {list.length === 0 && (
              <li className="copy p-6 text-center !text-[14px]">{threads.length === 0 ? 'No conversations yet. Each project gets one as soon as it is set up.' : `No messages match "${q}".`}</li>
            )}
          </ul>
        </div>

        {open ? (
          <div className="flex min-h-[70vh] flex-col lg:min-h-0">
            <a href="#/messages" className="lab mb-4 inline-flex items-center gap-2 transition-colors hover:!text-gold lg:hidden">
              <Icon name="back" size={14} /> All messages
            </a>
            <div className="panel flex flex-1 flex-col overflow-hidden">
              <ThreadView key={open.id} thread={open} />
            </div>
          </div>
        ) : (
          <div className="panel hidden flex-col items-center justify-center gap-3 p-10 text-center lg:flex">
            <Icon name="messages" size={28} className="text-gold" />
            <p className="copy max-w-[34ch] !text-[14px]">Pick a conversation. Each project has its own, shared with everyone on that project's team.</p>
          </div>
        )}
      </div>
    </>
  );
}
