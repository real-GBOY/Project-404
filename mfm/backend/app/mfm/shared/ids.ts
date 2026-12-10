import { createPrefixedId } from "@core/kernel/id.js";

/**
 * MFM's identifier prefixes, on Core's `<prefix>_<21 chars>` format: self-describing in logs,
 * URLs and audit rows (`art_…` is an article, `med_…` a media item).
 */
export type MfmIdPrefix = "art" | "arv" | "atr" | "pag" | "prv" | "sec" | "cat" | "tag" | "med";

export const mfmId = (prefix: MfmIdPrefix): string => createPrefixedId(prefix);
