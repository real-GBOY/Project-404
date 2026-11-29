import { useQuery } from "@tanstack/react-query";
import { api } from "./http";
import type { Category, Tag, TeamMember } from "./types";

/** Shared lookups used across screens (cached by TanStack Query). */
export const useCategories = () => useQuery({ queryKey: ["categories"], queryFn: () => api<Category[]>("/mfm/categories") });
export const useTags = () => useQuery({ queryKey: ["tags"], queryFn: () => api<Tag[]>("/mfm/tags") });

/** Display names for user ids, from the team list when the viewer may read it. */
export function usePeople(enabled: boolean) {
  const q = useQuery({ queryKey: ["team"], queryFn: () => api<TeamMember[]>("/mfm/team"), enabled, staleTime: 60_000 });
  const map = new Map((q.data ?? []).map((m) => [m.userId, m.displayName || m.email || "Teammate"]));
  return (id: string | null | undefined) => (id ? (map.get(id) ?? "Teammate") : "System");
}

export const termName = (t: { locales: Partial<Record<"en" | "ar", { name: string }>> } | undefined) => t?.locales.en?.name ?? t?.locales.ar?.name ?? "Untitled";
