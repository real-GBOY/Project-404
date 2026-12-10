import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { UserPlus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { Modal, useConfirm, useToast } from "@/components/ui/overlay";
import { Badge, Card, EmptyState, ErrorState, PageHeader, Skeleton } from "@/components/ui/surface";
import { formatDate } from "@/lib/format";
import { api, ApiError } from "@/lib/http";
import { useSession } from "@/lib/session";
import type { RoleInfo, TeamMember } from "@/lib/types";

export default function TeamPage() {
  const { can, session } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const team = useQuery({ queryKey: ["team"], queryFn: () => api<TeamMember[]>("/mfm/team") });
  const roles = useQuery({ queryKey: ["roles"], queryFn: () => api<RoleInfo[]>("/mfm/team/roles") });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ email: "", displayName: "", roleKey: "mfm_author" });
  const [error, setError] = useState<string | null>(null);
  const mayInvite = can("manage_members", "organization") && can("assign", "role");
  const mayAssign = can("assign", "role");

  const invite = useMutation({
    mutationFn: () => api<TeamMember>("/mfm/team/invite", { method: "POST", body: form }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["team"] });
      toast({ tone: "success", title: "Invitation sent", body: `${form.email} will get an email to set their password.` });
      setOpen(false);
      setForm({ email: "", displayName: "", roleKey: "mfm_author" });
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : "Couldn’t send the invitation."),
  });

  const changeRole = async (m: TeamMember, roleKey: string) => {
    try {
      await api(`/mfm/team/${m.userId}/role`, { method: "PUT", body: { roleKey } });
      void qc.invalidateQueries({ queryKey: ["team"] });
      toast({ tone: "success", title: "Role updated" });
    } catch (e) {
      toast({ tone: "error", title: "Couldn’t change the role", body: e instanceof Error ? e.message : undefined });
    }
  };
  const remove = async (m: TeamMember) => {
    if (!(await confirm({ title: `Remove ${m.displayName || m.email}?`, body: "They lose access to this workspace immediately. Their content stays.", confirm: "Remove", danger: true }))) return;
    try {
      await api(`/mfm/team/${m.userId}`, { method: "DELETE" });
      void qc.invalidateQueries({ queryKey: ["team"] });
      toast({ tone: "success", title: "Removed from the workspace" });
    } catch (e) {
      toast({ tone: "error", title: "Couldn’t remove", body: e instanceof Error ? e.message : undefined });
    }
  };

  return (
    <>
      <PageHeader eyebrow="Administration" title="Team & Members" description="Who can work in the MFM Workspace, and what each person can do." actions={mayInvite ? <Button onClick={() => { setError(null); setOpen(true); }}><UserPlus className="h-4 w-4" /> Invite teammate</Button> : null} />
      <Card>
        {team.isError ? (
          <ErrorState error={team.error} onRetry={() => void team.refetch()} />
        ) : !team.data ? (
          <div className="space-y-2 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>
        ) : team.data.length === 0 ? (
          <EmptyState icon={<Users className="h-5 w-5" />} title="No teammates yet" />
        ) : (
          <ul className="divide-y divide-border-row">
            {team.data.map((m) => (
              <li key={m.userId} className="flex flex-wrap items-center gap-4 px-5 py-3.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-surface font-display text-[13px] font-semibold text-primary-deep">{(m.displayName || m.email || "?").slice(0, 1).toUpperCase()}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium text-foreground">{m.displayName || m.email}</span>
                    {m.userId === session?.user?.id ? <Badge tone="primary">You</Badge> : null}
                    {m.status === "pending" ? <Badge tone="warning">Invited</Badge> : null}
                  </div>
                  <div className="truncate text-[12px] text-muted">{m.email} · joined {formatDate(m.joinedAt)}</div>
                </div>
                {mayAssign && m.userId !== session?.user?.id ? (
                  <Select aria-label={`Role for ${m.displayName || m.email}`} className="w-[220px]" value={m.roleKey ?? ""} onChange={(e) => void changeRole(m, e.target.value)}>
                    {!m.roleKey ? <option value="">No MFM role</option> : null}
                    {(roles.data ?? []).map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
                  </Select>
                ) : (
                  <Badge tone={m.roleKey ? "primary" : "neutral"}>{m.roleName ?? "No MFM role"}</Badge>
                )}
                {can("manage_members", "organization") && m.userId !== session?.user?.id ? <Button variant="danger-ghost" size="sm" onClick={() => void remove(m)}>Remove</Button> : null}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Modal
        open={open}
        onOpenChange={setOpen}
        title="Invite a teammate"
        description="They get an email to verify their address and set their own password."
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button loading={invite.isPending} disabled={!form.email || !form.displayName} onClick={() => invite.mutate()}>Send invitation</Button></>}
      >
        <div className="flex flex-col gap-4">
          {error ? <p className="rounded-lg bg-danger-surface px-3 py-2 text-[13px] text-danger">{error}</p> : null}
          <Field label="Full name">{(p) => <Input {...p} value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} autoFocus />}</Field>
          <Field label="Work email">{(p) => <Input {...p} type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />}</Field>
          <Field label="Role" hint={roles.data?.find((r) => r.key === form.roleKey)?.description}>
            {(p) => <Select {...p} value={form.roleKey} onChange={(e) => setForm({ ...form, roleKey: e.target.value })}>{(roles.data ?? []).map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</Select>}
          </Field>
        </div>
      </Modal>
    </>
  );
}
