import { createContext, useContext } from 'react';
import type { Ctx } from '../lib/types';

export type Internal = {
  ctx: Ctx;
  can: (key: string) => boolean;
};

export const InternalContext = createContext<Internal | null>(null);

export function useInternal() {
  const c = useContext(InternalContext);
  if (!c) throw new Error('useInternal outside InternalApp');
  return c;
}
