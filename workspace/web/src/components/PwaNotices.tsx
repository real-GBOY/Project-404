import { AnimatePresence, motion } from 'framer-motion';
import { applyUpdate, installApp, usePwa } from '../lib/pwa';
import { Icon } from './ui';

/** App-wide notices for the installable app: a new version is ready, or the connection dropped. */
export function PwaNotices() {
  const { updateReady, offline } = usePwa();
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(76px+env(safe-area-inset-bottom))] z-[180] flex flex-col items-center gap-2 px-4 md:bottom-6">
      <AnimatePresence>
        {offline && (
          <motion.div
            key="offline"
            role="status"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            className="pointer-events-auto flex items-center gap-2 rounded-full border border-[var(--line-strong)] bg-surface px-4 py-2 text-[13px] shadow-[var(--shadow)]"
          >
            <span className="h-2 w-2 rounded-full bg-danger" aria-hidden="true" />
            You are offline. You can look around; changes need a connection.
          </motion.div>
        )}
        {updateReady && (
          <motion.div
            key="update"
            role="status"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            className="pointer-events-auto flex items-center gap-3 rounded-[10px] border border-gold/60 bg-surface py-2 pe-2 ps-4 text-[13.5px] shadow-[var(--shadow)]"
          >
            A new version of the Workspace is ready.
            <button className="btn btn-gold !min-h-[34px] !px-3 text-[13px]" onClick={applyUpdate}>Reload</button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** "Install app" in the top bar, shown only while the browser offers it. */
export function InstallButton() {
  const { canInstall } = usePwa();
  if (!canInstall) return null;
  return (
    <button
      type="button"
      onClick={() => void installApp()}
      className="hidden h-[34px] items-center gap-2 rounded-full border border-[var(--line-strong)] px-3 text-[12.5px] text-copy transition-colors hover:border-gold hover:text-cream sm:flex"
    >
      <Icon name="download" size={14} /> Install app
    </button>
  );
}
