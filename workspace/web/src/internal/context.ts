import { createContext, useContext } from 'react';
import type { Ctx } from './kit';

export type Internal = {
  ctx: Ctx;
  can: (key: string) => boolean;
  /** Move into another workspace (a client's, or back to AURIC), then go to `hash`. */
  enter: (organizationId: string, hash?: string) => Promise<void>;
};

export const InternalContext = createContext<Internal | null>(null);

export function useInternal() {
  const c = useContext(InternalContext);
  if (!c) throw new Error('useInternal outside InternalApp');
  return c;
}
