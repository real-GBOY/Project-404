import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/overlay";
import { Card, ErrorState, PageHeader, Spinner } from "@/components/ui/surface";
import { api, ApiError } from "@/lib/http";

interface Settings {
  defaultLocale: "en" | "ar";
  siteUrl: string | null;
}

export default function SettingsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["settings"], queryFn: () => api<Settings>("/mfm/settings") });
  const [f, setF] = useState<Settings>({ defaultLocale: "en", siteUrl: "" });
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (q.data) setF({ defaultLocale: q.data.defaultLocale, siteUrl: q.data.siteUrl ?? "" });
  }, [q.data]);
  const save = useMutation({
    mutationFn: () => api<Settings>("/mfm/settings", { method: "PUT", body: { defaultLocale: f.defaultLocale, siteUrl: f.siteUrl?.trim() || null } }),
    onSuccess: (s) => {
      qc.setQueryData(["settings"], s);
      setError(null);
      toast({ tone: "success", title: "Settings saved" });
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : "Couldn’t save."),
  });
  return (
    <>
      <PageHeader eyebrow="Administration" title="Workspace Settings" description="Defaults for the MFM website content." />
      <Card className="max-w-2xl p-6">
        {q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <Spinner />
        ) : (
          <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            {error ? <p className="rounded-lg bg-danger-surface px-3 py-2 text-[13px] text-danger">{error}</p> : null}
            <Field label="Default language" hint="The language the website opens in.">
              {(p) => <Select {...p} value={f.defaultLocale} onChange={(e) => setF({ ...f, defaultLocale: e.target.value as Settings["defaultLocale"] })}><option value="en">English</option><option value="ar">العربية</option></Select>}
            </Field>
            <Field label="Website address" hint="Used for previews and canonical links, e.g. https://www.mfmpr.com">
              {(p) => <Input {...p} dir="ltr" type="url" placeholder="https://www.mfmpr.com" value={f.siteUrl ?? ""} onChange={(e) => setF({ ...f, siteUrl: e.target.value })} />}
            </Field>
            <div>
              <Button type="submit" loading={save.isPending}>Save settings</Button>
            </div>
          </form>
        )}
      </Card>
    </>
  );
}
