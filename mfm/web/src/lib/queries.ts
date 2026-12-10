import { useQuery } from "@tanstack/react-query";
import { api } from "./http";
import type { Category, Tag } from "./types";

/** Shared lookups used across screens (cached by TanStack Query). */
export const useCategories = () => useQuery({ queryKey: ["categories"], queryFn: () => api<Category[]>("/mfm/categories") });
export const useTags = () => useQuery({ queryKey: ["tags"], queryFn: () => api<Tag[]>("/mfm/tags") });

/** Display names for user ids (names only; any workspace member may read them). */
export function usePeople() {
  const q = useQuery({ queryKey: ["people"], queryFn: () => api<{ userId: string; displayName: string | null }[]>("/mfm/team/people"), staleTime: 60_000 });
  const map = new Map((q.data ?? []).map((m) => [m.userId, m.displayName || "Teammate"]));
  return (id: string | null | undefined) => (id ? (map.get(id) ?? "Former teammate") : "System");
}

export const termName = (t: { locales: Partial<Record<"en" | "ar", { name: string }>> } | undefined) => t?.locales.en?.name ?? t?.locales.ar?.name ?? "Untitled";
