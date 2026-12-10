import { Fragment } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Minus } from "lucide-react";
import { Card, ErrorState, PageHeader, Spinner } from "@/components/ui/surface";
import { api } from "@/lib/http";
import type { RoleInfo } from "@/lib/types";

/** Human names for MFM's permissions, grouped as the brief describes them. */
const GROUPS: { title: string; perms: [string, string][] }[] = [
  { title: "Workspace", perms: [["read:mfm_dashboard", "Open the workspace"], ["read:mfm_analytics", "View analytics and activity"], ["manage:mfm_settings", "Change workspace settings"]] },
  {
    title: "Articles",
    perms: [
      ["read:mfm_article", "View articles"],
      ["create:mfm_article", "Create drafts"],
      ["update:mfm_article", "Edit own articles"],
      ["update_any:mfm_article", "Edit anyone’s articles"],
      ["submit:mfm_article", "Submit for review"],
      ["review:mfm_article", "Approve or request changes"],
      ["schedule:mfm_article", "Schedule"],
      ["publish:mfm_article", "Publish and unpublish"],
      ["delete:mfm_article", "Archive and delete"],
    ],
  },
  { title: "Pages", perms: [["read:mfm_page", "View pages"], ["create:mfm_page", "Create pages"], ["update:mfm_page", "Edit pages"], ["publish:mfm_page", "Publish pages"]] },
  { title: "Media, taxonomy and SEO", perms: [["upload:mfm_media", "Upload media"], ["update:mfm_media", "Edit media details"], ["delete:mfm_media", "Delete media"], ["manage:mfm_taxonomy", "Manage categories and tags"], ["manage:mfm_seo", "Edit SEO settings"]] },
  { title: "Team", perms: [["manage_members:organization", "Invite and remove teammates"], ["assign:role", "Change roles"]] },
];

export default function RolesPage() {
  const roles = useQuery({ queryKey: ["roles"], queryFn: () => api<RoleInfo[]>("/mfm/team/roles") });
  return (
    <>
      <PageHeader eyebrow="Administration" title="Roles & Permissions" description="What each role can do. Every action is checked by the server, whatever the screen shows." />
      <Card className="overflow-x-auto">
        {roles.isError ? (
          <ErrorState error={roles.error} onRetry={() => void roles.refetch()} />
        ) : !roles.data ? (
          <Spinner />
        ) : (
          <table className="w-full min-w-[820px] text-[13px]">
            <thead className="sticky top-0 bg-surface">
              <tr className="border-b border-border">
                <th className="px-5 py-3 text-left text-[11.5px] font-medium uppercase tracking-wider text-muted">Permission</th>
                {roles.data.map((r) => (
                  <th key={r.key} className="px-2 py-3 text-center align-bottom" title={r.description}>
                    <span className="block text-[12px] font-semibold leading-tight text-foreground">{r.name.replace(" / Workspace Admin", "")}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {GROUPS.map((g) => (
                <Fragment key={g.title}>
                  <tr className="bg-surface-subtle">
                    <td colSpan={roles.data.length + 1} className="px-5 py-2 text-[11.5px] font-semibold uppercase tracking-wider text-secondary">{g.title}</td>
                  </tr>
                  {g.perms.map(([key, label]) => (
                    <tr key={key} className="border-b border-border-row">
                      <td className="px-5 py-2.5 text-body">{label}</td>
                      {roles.data.map((r) => (
                        <td key={r.key} className="px-2 py-2.5 text-center">
                          {r.permissions.includes(key) ? <Check className="mx-auto h-4 w-4 text-primary" aria-label="Allowed" /> : <Minus className="mx-auto h-4 w-4 text-faint" aria-label="Not allowed" />}
                        </td>
                      ))}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
