import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  useEmployeeInvitations,
  useResendAdminInvitation,
  useRevokeAdminInvitation,
} from "../admin-management.hooks";
import type { AdminInvitation } from "../admin-management.types";
import {
  formatAdminManagementDate,
  getAdminManagementErrorMessage,
  invitationStatusLabel,
} from "../admin-management.utils";

export default function EmployeeInvitationsPanel() {
  const query = useEmployeeInvitations();
  const resend = useResendAdminInvitation();
  const revoke = useRevokeAdminInvitation();
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const invitations = query.data ?? [];
  const selected = invitations.find((item) => item.id === revokeId);
  const visible = invitations;

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const resendInvitation = async (invitation: AdminInvitation) => {
    try {
      const result = await resend.mutateAsync(invitation.id);
      toast.success(
        invitation.status === "activation_pending" && result.status === "active"
          ? "Verified account recovered and ready for login. Confirmation email is optional."
          : "Invitation email sent.",
      );
    } catch (error) {
      toast.error(getAdminManagementErrorMessage(error, "The invitation could not be resent."));
    }
  };

  const revokeInvitation = async () => {
    if (!selected) return;
    try {
      await revoke.mutateAsync(selected.id);
      toast.success("Employee invitation revoked.");
      setRevokeId(null);
    } catch (error) {
      toast.error(getAdminManagementErrorMessage(error, "The invitation could not be revoked."));
    }
  };

  return (
    <section className="space-y-4" aria-labelledby="employee-invitations-heading">
      <div>
        <h2 id="employee-invitations-heading" className="text-base font-semibold">
          Pending Employee invitations
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Invitations awaiting email verification, setup, or historical recovery.
        </p>
      </div>

      {query.isLoading ? (
        <Card className="shadow-none"><CardContent className="p-5 text-sm text-muted-foreground" role="status">Loading Employee invitations…</CardContent></Card>
      ) : query.isError ? (
        <Card className="shadow-none">
          <CardContent className="flex items-center justify-between gap-3 p-5">
            <p className="text-sm text-destructive" role="alert">Employee invitations could not be loaded.</p>
            <Button type="button" variant="outline" onClick={() => void query.refetch()}>Retry</Button>
          </CardContent>
        </Card>
      ) : visible.length === 0 ? (
        <Card className="shadow-none"><CardContent className="p-5 text-sm text-muted-foreground">No open Employee invitations.</CardContent></Card>
      ) : (
        <div className="space-y-3">
          {visible.map((invitation) => {
            const expired = new Date(invitation.expiresAt).getTime() <= now;
            const canResend =
              !expired && ["pending", "verified", "activation_pending"].includes(invitation.status);
            const canRevoke =
              !expired && ["pending", "verified"].includes(invitation.status);
            return (
              <Card key={invitation.id} className="shadow-none">
                <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="break-all font-medium">{invitation.email}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {invitationStatusLabel(invitation.status, invitation.expiresAt)} ·
                      {" "}Expires {formatAdminManagementDate(invitation.expiresAt)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {canResend && (
                      <Button type="button" variant="outline" disabled={resend.isPending || revoke.isPending} onClick={() => void resendInvitation(invitation)}>
                        {invitation.status === "activation_pending" ? "Recover verified account" : "Resend"}
                      </Button>
                    )}
                    {canRevoke && (
                      <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" disabled={resend.isPending || revoke.isPending} onClick={() => setRevokeId(invitation.id)}>
                        Revoke
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={Boolean(revokeId)} onOpenChange={(open) => !open && setRevokeId(null)}>
        <DialogContent>
          <DialogTitle>Revoke Employee invitation?</DialogTitle>
          <DialogDescription>
            {selected
              ? `The invitation for ${selected.email} will no longer be usable. This cannot be undone.`
              : "This invitation will no longer be usable."}
          </DialogDescription>
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" disabled={revoke.isPending} onClick={() => setRevokeId(null)}>Keep invitation</Button>
            <Button type="button" variant="destructive" disabled={revoke.isPending || !selected} onClick={() => void revokeInvitation()}>
              {revoke.isPending ? "Revoking…" : "Revoke invitation"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
