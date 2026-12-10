import { useEffect, useState } from "react";
import { api, getSession } from "./http";

/**
 * Resolve a media-library id to something an <img> can show. R2 gives a direct (signed or public)
 * URL; Core's local development driver serves files through the API, which needs the bearer
 * token, so those are fetched once and shown as an object URL. Cached per id for the page's life.
 */
const cache = new Map<string, Promise<string>>();

export function resolveMediaUrl(id: string): Promise<string> {
  let p = cache.get(id);
  if (!p) {
    p = api<{ url: string }>(`/mfm/media/${encodeURIComponent(id)}/url`).then(async ({ url }) => {
      if (!url.startsWith("/")) return url;
      const res = await fetch(url, { headers: { authorization: `Bearer ${getSession()?.accessToken ?? ""}` } });
      if (!res.ok) throw new Error("media unavailable");
      return URL.createObjectURL(await res.blob());
    });
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
}

export function useMediaUrl(id: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setUrl(null);
    if (id) resolveMediaUrl(id).then((u) => alive && setUrl(u)).catch(() => alive && setUrl(null));
    return () => {
      alive = false;
    };
  }, [id]);
  return url;
}
