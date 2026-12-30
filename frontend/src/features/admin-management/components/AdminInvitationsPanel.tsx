import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Card, CardContent } from "@/components/ui/card";
import {
  useAdminInvitation,
  useAdminInvitations,
  useResendAdminInvitation,
  useRevokeAdminInvitation,
} from "../admin-management.hooks";
import type { AdminInvitation } from "../admin-management.types";
import {
  formatAdminManagementDate,
  getAdminManagementErrorMessage,
  invitationStatusLabel,
} from "../admin-management.utils";

const PAGE_SIZE = 10;
const ALL_STATES = "all";
const EMPTY_INVITATIONS: AdminInvitation[] = [];

function effectiveInvitationStatus(invitation: AdminInvitation, now = Date.now()) {
  if (
    ["pending", "verified"].includes(invitation.status) &&
    new Date(invitation.expiresAt).getTime() <= now
  ) {
    return "expired";
  }
  return invitation.status;
}

function InvitationStatus({ invitation }: { invitation: AdminInvitation }) {
  const status = effectiveInvitationStatus(invitation);
  const classes =
    status === "pending"
      ? "bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-200"
      : status === "activation_pending"
        ? "bg-rose-100 text-rose-950 dark:bg-rose-950 dark:text-rose-200"
        : status === "verified" || status === "completed"
          ? "bg-emerald-100 text-emerald-950 dark:bg-emerald-950 dark:text-emerald-200"
          : "bg-muted text-muted-foreground";
  return (
    <span className={`inline-flex min-h-6 max-w-full items-center rounded px-2 text-xs font-medium ${classes}`}>
      {invitationStatusLabel(status)}
    </span>
  );
}

export default function AdminInvitationsPanel() {
  const invitationsQuery = useAdminInvitations();
  const resendMutation = useResendAdminInvitation();
  const revokeMutation = useRevokeAdminInvitation();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState(ALL_STATES);
  const [page, setPage] = useState(1);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  const invitations = invitationsQuery.data ?? EMPTY_INVITATIONS;
  const selectedInvitation = invitations.find(({ id }) => id === revokeId);
  const filteredInvitations = useMemo(() => {
    const query = search.trim().toLowerCase();
    return invitations.filter((invitation) => {
      const state = effectiveInvitationStatus(invitation, now);
      if (statusFilter !== ALL_STATES && state !== statusFilter) return false;
      return !query || invitation.email.toLowerCase().includes(query);
    });
  }, [invitations, now, search, statusFilter]);
  const totalPages = Math.max(1, Math.ceil(filteredInvitations.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visibleInvitations = filteredInvitations.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );
  const firstVisible =
    filteredInvitations.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const lastVisible = Math.min(currentPage * PAGE_SIZE, filteredInvitations.length);

  const updateSearch = (value: string) => {
    setSearch(value);
    setPage(1);
  };
  const updateStateFilter = (value: string) => {
    setStatusFilter(value);
    setPage(1);
  };

  useEffect(() => {
    const intervalId = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(intervalId);
  }, []);

  const resend = async (invitation: AdminInvitation) => {
    try {
      const result = await resendMutation.mutateAsync(invitation.id);
      if (result.status === "active") {
        toast.success(
          "Verified account recovered and ready for login. Confirmation email is optional.",
        );
      } else {
        toast.success("Invitation email sent.");
      }
      setNow(Date.now());
    } catch (error) {
      toast.error(
        getAdminManagementErrorMessage(
          error,
          "The invitation email could not be sent.",
        ),
      );
    }
  };

  const revoke = async () => {
    if (!selectedInvitation) return;
    try {
      await revokeMutation.mutateAsync(selectedInvitation.id);
      toast.success("Invitation revoked.");
      setRevokeId(null);
    } catch (error) {
      toast.error(
        getAdminManagementErrorMessage(
          error,
          "The invitation could not be revoked.",
        ),
      );
    }
  };

  return (
    <section aria-labelledby="pending-invitations-heading" className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id="pending-invitations-heading" className="text-base font-semibold">
            Pending invitations
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {invitationsQuery.data
              ? `${invitations.length} open Admin ${invitations.length === 1 ? "invitation" : "invitations"}`
              : "Admin invitations awaiting account setup"}
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-[minmax(240px,1fr)_220px]">
          <label className="space-y-1.5 text-sm font-medium">
            Search invitations
            <input
              type="search"
              value={search}
              onChange={(event) => updateSearch(event.target.value)}
              placeholder="Recipient email"
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm font-normal"
            />
          </label>
          <label className="space-y-1.5 text-sm font-medium">
            Invitation state
            <select
              value={statusFilter}
              onChange={(event) => updateStateFilter(event.target.value)}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm font-normal"
            >
              <option value={ALL_STATES}>All states</option>
              <option value="pending">Pending verification</option>
              <option value="verified">Email verified</option>
              <option value="activation_pending">Verified setup awaiting recovery</option>
            </select>
          </label>
        </div>
      </div>

      <p className="text-sm text-muted-foreground">
        The invitation API does not return recipient names, phone numbers, or
        stored delivery state. Resending a pending invitation confirms its
        setup email was accepted; recovering a historical setup does not depend
        on confirmation email delivery.
      </p>

      {invitationsQuery.isLoading ? (
        <Card className="shadow-none">
          <CardContent className="space-y-4 p-5" role="status" aria-label="Loading Admin invitations">
            <div className="h-5 w-44 animate-pulse rounded bg-muted" />
            <div className="h-12 animate-pulse rounded bg-muted/70" />
            <div className="h-12 animate-pulse rounded bg-muted/70" />
          </CardContent>
        </Card>
      ) : invitationsQuery.isError ? (
        <Card className="shadow-none">
          <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-destructive" role="alert">
              {getAdminManagementErrorMessage(
                invitationsQuery.error,
                "Admin invitations could not be loaded.",
              )}
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => void invitationsQuery.refetch()}
            >
              Retry
            </Button>
          </CardContent>
        </Card>
      ) : filteredInvitations.length === 0 ? (
        <Card className="shadow-none">
          <CardContent className="p-6 text-sm text-muted-foreground">
            {invitations.length === 0
              ? "No open Admin invitations. Employee invitations are intentionally not shown here."
              : "No invitations match these filters."}
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="hidden overflow-hidden rounded-lg border bg-card xl:block">
            <table className="w-full table-fixed text-left text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr className="h-10">
                  <th scope="col" className="w-[24%] px-4 font-normal">Recipient email</th>
                  <th scope="col" className="w-[17%] px-4 font-normal">Created</th>
                  <th scope="col" className="w-[17%] px-4 font-normal">Expires</th>
                  <th scope="col" className="w-[19%] px-4 font-normal">Invitation state</th>
                  <th scope="col" className="w-[11%] px-4 font-normal">Delivery</th>
                  <th scope="col" className="w-[12%] px-4 font-normal">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleInvitations.map((invitation) => (
                  <tr key={invitation.id} className="border-t border-border/70">
                    <th scope="row" className="truncate px-4 py-3 font-medium">{invitation.email}</th>
                    <td className="truncate px-4 py-3 text-muted-foreground">{formatAdminManagementDate(invitation.createdAt)}</td>
                    <td className="truncate px-4 py-3 text-muted-foreground">{formatAdminManagementDate(invitation.expiresAt)}</td>
                    <td className="px-4 py-3"><InvitationStatus invitation={invitation} /></td>
                    <td className="px-4 py-3 text-muted-foreground" title="Email delivery state is not returned by the invitation API">Not reported</td>
                    <td className="px-3 py-2">
                      <InvitationActions
                        invitation={invitation}
                        busy={resendMutation.isPending || revokeMutation.isPending}
                        now={now}
                        onDetails={() => setDetailsId(invitation.id)}
                        onResend={() => void resend(invitation)}
                        onRevoke={() => setRevokeId(invitation.id)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-3 xl:hidden">
            {visibleInvitations.map((invitation) => (
              <Card key={invitation.id} className="shadow-none">
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="break-all font-medium">{invitation.email}</h3>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Created {formatAdminManagementDate(invitation.createdAt)}
                      </p>
                    </div>
                    <InvitationStatus invitation={invitation} />
                  </div>
                  <dl className="grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <dt className="text-xs text-muted-foreground">Expires</dt>
                      <dd className="mt-0.5">{formatAdminManagementDate(invitation.expiresAt)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Email delivery</dt>
                      <dd className="mt-0.5 text-muted-foreground">Not reported</dd>
                    </div>
                  </dl>
                  <InvitationActions
                    invitation={invitation}
                    busy={resendMutation.isPending || revokeMutation.isPending}
                    now={now}
                    onDetails={() => setDetailsId(invitation.id)}
                    onResend={() => void resend(invitation)}
                    onRevoke={() => setRevokeId(invitation.id)}
                  />
                </CardContent>
              </Card>
            ))}
          </div>

          {totalPages > 1 && (
            <div className="flex flex-col gap-3 text-sm sm:flex-row sm:items-center sm:justify-between">
              <p className="text-muted-foreground">
                {firstVisible}–{lastVisible} of {filteredInvitations.length}
              </p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={currentPage <= 1}
                  onClick={() => setPage(currentPage - 1)}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={currentPage >= totalPages}
                  onClick={() => setPage(currentPage + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      <InvitationDetailsDialog
        id={detailsId}
        onOpenChange={(open) => {
          if (!open) setDetailsId(null);
        }}
      />
      <Dialog
        open={Boolean(revokeId)}
        onOpenChange={(open) => {
          if (!open && !revokeMutation.isPending) setRevokeId(null);
        }}
      >
        <DialogContent>
          <DialogTitle>Revoke Admin invitation?</DialogTitle>
          <DialogDescription>
            {selectedInvitation
              ? `The invitation for ${selectedInvitation.email} will no longer be usable. This cannot be undone.`
              : "This invitation will no longer be usable."}
          </DialogDescription>
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              disabled={revokeMutation.isPending}
              onClick={() => setRevokeId(null)}
            >
              Keep invitation
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={!selectedInvitation || revokeMutation.isPending}
              onClick={() => void revoke()}
            >
              {revokeMutation.isPending ? "Revoking…" : "Revoke invitation"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function InvitationActions({
  invitation,
  busy,
  now,
  onDetails,
  onResend,
  onRevoke,
}: {
  invitation: AdminInvitation;
  busy: boolean;
  now: number;
  onDetails: () => void;
  onResend: () => void;
  onRevoke: () => void;
}) {
  const expiresAt = new Date(invitation.expiresAt).getTime();
  const expired = Number.isFinite(expiresAt) && expiresAt <= now;
  const canResend =
    !expired &&
    ["pending", "verified", "activation_pending"].includes(invitation.status);
  const canRevoke =
    !expired && ["pending", "verified"].includes(invitation.status);

  return (
    <div className="flex flex-wrap items-center gap-1">
      <Button type="button" variant="ghost" className="min-h-10" disabled={busy} onClick={onDetails}>
        Details
      </Button>
      {canResend && (
        <Button type="button" variant="ghost" className="min-h-10" disabled={busy} onClick={onResend}>
          {invitation.status === "activation_pending" ? "Recover verified account" : "Resend"}
        </Button>
      )}
      {canRevoke && (
        <Button
          type="button"
          variant="ghost"
          className="min-h-10 text-destructive hover:text-destructive"
          disabled={busy}
          onClick={onRevoke}
        >
          Revoke
        </Button>
      )}
    </div>
  );
}

function InvitationDetailsDialog({
  id,
  onOpenChange,
}: {
  id: string | null;
  onOpenChange: (open: boolean) => void;
}) {
  const query = useAdminInvitation(id);

  return (
    <Dialog open={Boolean(id)} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogTitle>Invitation details</DialogTitle>
        <DialogDescription>
          Safe invitation status only. Setup links, tokens and verification codes are never shown.
        </DialogDescription>
        {query.isLoading ? (
          <p className="py-5 text-sm text-muted-foreground" role="status">Loading invitation details…</p>
        ) : query.isError ? (
          <div className="space-y-3 py-4">
            <p className="text-sm text-destructive" role="alert">
              {getAdminManagementErrorMessage(query.error, "Invitation details could not be loaded.")}
            </p>
            <Button type="button" variant="outline" onClick={() => void query.refetch()}>
              Retry
            </Button>
          </div>
        ) : query.data ? (
          <dl className="mt-4 grid gap-4 sm:grid-cols-2">
            <DetailField label="Recipient email" value={query.data.email} />
            <DetailField label="Role" value="Admin" />
            <DetailField label="Invitation state" value={invitationStatusLabel(query.data.status, query.data.expiresAt)} />
            <DetailField label="Created" value={formatAdminManagementDate(query.data.createdAt)} />
            <DetailField label="Expires" value={formatAdminManagementDate(query.data.expiresAt)} />
            <DetailField label="Recipient name" value="Not returned by API" />
            <DetailField label="Phone number" value="Not returned by API" />
            <DetailField label="Email delivery" value="Not returned by API" />
          </dl>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function DetailField({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words text-sm">{value}</dd>
    </div>
  );
}
