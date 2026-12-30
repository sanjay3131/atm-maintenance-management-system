import { useEffect, useState } from "react";
import { toast } from "sonner";
import { LoaderCircle } from "lucide-react";
import { useAuth } from "@/features/auth/auth-context";
import { readSavedLanguagePreference } from "@/features/employee-portal/i18n";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  useApprovePasswordResetRequest,
  useAuthorizePasswordReset,
  usePasswordResetAuthorization,
  useRejectPasswordResetRequest,
  useRenewPasswordResetAuthorization,
  useResendPasswordResetOtp,
  useRevokePasswordResetAuthorization,
  useRetryPasswordResetOtp,
} from "../admin-management.hooks";
import type {
  PasswordResetRequestAction,
} from "../admin-management.types";
import { getPasswordResetCopy } from "../password-reset.i18n";

type ResetAction =
  | "approve"
  | "reject"
  | "authorize"
  | "renew"
  | "revoke";

function formatRemainingTime(milliseconds: number, language: "en" | "ta") {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  const remainder = seconds % 60;
  if (language === "ta") {
    if (days > 0) return `${days} நாள் ${hours} மணி`;
    if (hours > 0) return `${hours} மணி ${minutes} நிமிடம்`;
    if (minutes > 0) return `${minutes} நிமிடம் ${remainder} விநாடி`;
    return `${remainder} விநாடி`;
  }
  return days > 0
    ? `${days}d ${hours}h ${minutes}m`
    : hours > 0
      ? `${hours}h ${minutes}m ${remainder}s`
      : `${minutes}m ${remainder}s`;
}

function formatResetDate(value: string | null | undefined, language: "en" | "ta") {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(language === "ta" ? "ta-IN" : "en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export default function PasswordResetAuthorizationPanel({
  account,
}: {
  account: {
    _id: string;
    status: string;
    name: string;
    targetRole: "admin" | "employee";
    employeeCode?: string;
  };
}) {
  const { user } = useAuth();
  const languageCode = readSavedLanguagePreference();
  const copy = getPasswordResetCopy(languageCode);
  const isSuperAdmin = user?.userType === "superAdmin";
  const isEligible =
    account.status === "active" &&
    (account.targetRole === "admin" || account.targetRole === "employee");
  const query = usePasswordResetAuthorization(
    isSuperAdmin && isEligible ? account._id : null,
  );
  const approveMutation = useApprovePasswordResetRequest();
  const rejectMutation = useRejectPasswordResetRequest();
  const authorizeMutation = useAuthorizePasswordReset();
  const renewMutation = useRenewPasswordResetAuthorization();
  const revokeMutation = useRevokePasswordResetAuthorization();
  const retryMutation = useRetryPasswordResetOtp();
  const resendMutation = useResendPasswordResetOtp();
  const [now, setNow] = useState(0);
  const [confirmAction, setConfirmAction] = useState<ResetAction | null>(null);
  const data = query.data;
  const status = data?.status;
  const pending = status === "pendingApproval";
  const authorizationExpiresAt = data?.expiresAt
    ? new Date(data.expiresAt).getTime()
    : Number.NaN;
  const expiredByTime =
    status === "authorized" &&
    Number.isFinite(authorizationExpiresAt) &&
    authorizationExpiresAt <= now;
  const activeAuthorization =
    status === "authorized" && !expiredByTime ? data : null;
  const dispatchState = (
    data?.dispatchState ?? data?.otpEmailDeliveryState ?? ""
  ).toLowerCase();
  const resendAt = data?.otpResendAvailableAt
    ? new Date(data.otpResendAvailableAt).getTime()
    : Number.NaN;
  const dispatchLeaseUntil = data?.otpDispatchLeaseUntil
    ? new Date(data.otpDispatchLeaseUntil).getTime()
    : Number.NaN;
  const retryAt = data?.retryAvailableAt
    ? new Date(data.retryAvailableAt).getTime()
    : Number.isFinite(resendAt)
      ? resendAt
      : dispatchLeaseUntil;
  const cooldownRemaining =
    Number.isFinite(retryAt) && retryAt > now ? retryAt - now : 0;
  const otpExpirationTime = data?.otpExpiresAt
    ? new Date(data.otpExpiresAt).getTime()
    : Number.NaN;
  const otpExpired =
    Number.isFinite(otpExpirationTime) && otpExpirationTime <= now;
  const sendCount = data?.otpSendCount;
  const sendsRemaining =
    typeof sendCount === "number" ? Math.max(0, 6 - sendCount) : null;
  const attemptsRemaining =
    typeof data?.cumulativeOtpFailedAttempts === "number"
      ? Math.max(0, 10 - data.cumulativeOtpFailedAttempts)
      : null;
  const retryAllowedState = ["failed", "uncertain", "pending"].includes(
    dispatchState,
  );
  const retryAllowed =
    retryAllowedState ||
    (dispatchState === "dispatching" && cooldownRemaining === 0);
  const resendAllowed = dispatchState === "accepted";
  const canSendAgain =
    (sendsRemaining === null || sendsRemaining > 0) &&
    (data?.cumulativeOtpFailedAttempts === undefined ||
      data.cumulativeOtpFailedAttempts < 10);
  const busy =
    approveMutation.isPending ||
    rejectMutation.isPending ||
    authorizeMutation.isPending ||
    renewMutation.isPending ||
    revokeMutation.isPending ||
    retryMutation.isPending ||
    resendMutation.isPending;

  useEffect(() => {
    const initialTick = window.setTimeout(() => setNow(Date.now()), 0);
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearTimeout(initialTick);
      window.clearInterval(timer);
    };
  }, []);

  const refetchResetStatus = query.refetch;

  useEffect(() => {
    if (expiredByTime) void refetchResetStatus();
  }, [expiredByTime, refetchResetStatus]);

  if (!isSuperAdmin) return null;

  const actionCopy: Record<
    ResetAction,
    { title: string; description: string; submit: string }
  > = {
    approve: {
      title: copy.approveTitle,
      description: copy.approveConfirmation,
      submit: copy.approve,
    },
    reject: {
      title: copy.rejectTitle,
      description: copy.rejectConfirmation,
      submit: copy.reject,
    },
    authorize: {
      title: copy.directTitle,
      description: copy.directConfirmation,
      submit: copy.directAction,
    },
    renew: {
      title: copy.renewTitle,
      description: copy.renewConfirmation,
      submit: copy.renew,
    },
    revoke: {
      title: copy.revokeTitle,
      description: copy.revokeConfirmation,
      submit: copy.revoke,
    },
  };

  const runAction = async () => {
    if (!confirmAction || busy) return;
    try {
      if (confirmAction === "approve" || confirmAction === "reject") {
        if (!data?.id) throw new Error(copy.actionFailed);
        const action: PasswordResetRequestAction = {
          userId: account._id,
          requestId: data.id,
        };
        if (confirmAction === "approve") {
          await approveMutation.mutateAsync(action);
        } else {
          await rejectMutation.mutateAsync(action);
        }
      } else if (confirmAction === "authorize") {
        await authorizeMutation.mutateAsync(account._id);
      } else if (confirmAction === "renew") {
        await renewMutation.mutateAsync(account._id);
      } else {
        await revokeMutation.mutateAsync(account._id);
      }

      const successMessage: Record<ResetAction, string> = {
        approve: copy.approveDone,
        reject: copy.rejectDone,
        authorize: copy.authorizeDone,
        renew: copy.renewDone,
        revoke: copy.revokeDone,
      };
      toast.success(successMessage[confirmAction]);
      setConfirmAction(null);
    } catch {
      toast.error(copy.actionFailed);
      await refetchResetStatus();
    }
  };

  const runDispatch = async (action: "retry" | "resend") => {
    if (busy) return;
    try {
      if (action === "retry") {
        await retryMutation.mutateAsync(account._id);
      } else {
        await resendMutation.mutateAsync(account._id);
      }
    } catch {
      toast.error(copy.actionFailed);
      await refetchResetStatus();
    }
  };

  const terminalMessage =
    status === "consumed"
      ? copy.completed
      : status === "rejected"
        ? copy.rejected
        : status === "revoked"
          ? copy.revoked
          : status === "expired" || expiredByTime
            ? copy.expired
            : status === "authorized" || status === "otpVerified"
              ? null
                : null;

  const accountRole =
    account.targetRole === "employee" ? copy.roleEmployee : copy.roleAdmin;
  const canStartDirectly = ![
    "pendingApproval",
    "authorized",
    "otpVerified",
  ].includes(status ?? "");

  return (
    <Card className="shadow-none">
      <CardHeader className="p-5 pb-3">
        <CardTitle className="text-base">{copy.accountSecurity}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 p-5 pt-0">
        {!isEligible ? (
          <p className="text-sm text-muted-foreground">{copy.inactive}</p>
        ) : query.isLoading ? (
          <p className="text-sm text-muted-foreground" role="status">
            {copy.checking}
          </p>
        ) : query.isError ? (
          <div className="space-y-3">
            <p className="text-sm text-destructive" role="alert">
              {copy.loadFailed}
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => void query.refetch()}
            >
              {copy.retry}
            </Button>
          </div>
        ) : pending && data ? (
          <div className="space-y-4">
            <div className="space-y-1">
              <p className="text-sm font-semibold">{copy.pendingTitle}</p>
              <p className="text-sm text-muted-foreground">
                {copy.requestedBy(account.name || accountRole)}
              </p>
              <p className="text-sm text-muted-foreground">
                {copy.requestedAt}: {formatResetDate(data.requestedAt, languageCode)}
              </p>
              {account.employeeCode && (
                <p className="text-sm text-muted-foreground">
                  {copy.employeeCode}: {account.employeeCode}
                </p>
              )}
              <p className="text-sm text-amber-700 dark:text-amber-300">
                {copy.pendingApproval}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={busy || !data.id}
                onClick={() => setConfirmAction("approve")}
              >
                {copy.approve}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy || !data.id}
                onClick={() => setConfirmAction("reject")}
              >
                {copy.reject}
              </Button>
            </div>
          </div>
        ) : status === "otpVerified" && data ? (
          <div className="space-y-3">
            <p className="text-sm font-medium text-emerald-800 dark:text-emerald-300">
              {copy.otpVerified}
            </p>
            {data.expiresAt && (
              <SecurityField
                label={copy.authorizationExpires}
                value={formatResetDate(data.expiresAt, languageCode)}
              />
            )}
          </div>
        ) : activeAuthorization ? (
          <div className="space-y-4">
            <div className="space-y-2">
              <p className="text-sm font-medium text-emerald-800 dark:text-emerald-300">
                {copy.approved}
              </p>
              {dispatchState === "dispatching" && (
                <p
                  role="status"
                  className="flex items-center gap-2 text-sm text-muted-foreground"
                >
                  <LoaderCircle
                    className="size-4 animate-spin"
                    aria-hidden="true"
                  />
                  {copy.dispatching}
                </p>
              )}
              {dispatchState === "accepted" && (
                <>
                  <p className="text-sm text-emerald-800 dark:text-emerald-300">
                    {copy.accepted}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {copy.acceptedNotice}
                  </p>
                </>
              )}
              {dispatchState === "failed" && (
                <p className="text-sm text-destructive">{copy.failed}</p>
              )}
              {dispatchState === "uncertain" && (
                <p className="text-sm text-amber-700 dark:text-amber-300">
                  {copy.uncertain}
                </p>
              )}
              {!["dispatching", "accepted", "failed", "uncertain"].includes(
                dispatchState,
              ) && (
                <p className="text-sm text-muted-foreground">
                  {copy.dispatchUnknown}
                </p>
              )}
            </div>

            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              {activeAuthorization.expiresAt && (
                <SecurityField
                  label={copy.authorizationExpires}
                  value={formatResetDate(activeAuthorization.expiresAt, languageCode)}
                />
              )}
              {activeAuthorization.otpExpiresAt && (
                <SecurityField
                  label={copy.otpExpires}
                  value={formatResetDate(activeAuthorization.otpExpiresAt, languageCode)}
                />
              )}
            </dl>
            {otpExpired && (
              <p className="text-sm text-amber-700 dark:text-amber-300">
                {copy.otpExpired}
              </p>
            )}
            {sendsRemaining !== null && (
              <p className="text-sm text-muted-foreground">
                {copy.sendsRemaining(sendsRemaining)}
              </p>
            )}
            {attemptsRemaining !== null && (
              <p className="text-sm text-muted-foreground">
                {copy.verificationAttemptsRemaining(attemptsRemaining)}
              </p>
            )}

            {retryAllowed && canSendAgain && (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">
                  {copy.retryExplanation}
                </p>
                {cooldownRemaining > 0 ? (
                  <p className="text-sm text-muted-foreground" role="status">
                    {copy.cooldown(
                      formatRemainingTime(cooldownRemaining, languageCode),
                    )}
                  </p>
                ) : (
                  <Button
                    type="button"
                    disabled={busy}
                    onClick={() => void runDispatch("retry")}
                  >
                    {retryMutation.isPending ? copy.retrying : copy.retrySend}
                  </Button>
                )}
              </div>
            )}
            {resendAllowed && canSendAgain && (
              <div className="space-y-2">
                {cooldownRemaining > 0 ? (
                  <p className="text-sm text-muted-foreground" role="status">
                    {copy.cooldown(
                      formatRemainingTime(cooldownRemaining, languageCode),
                    )}
                  </p>
                ) : (
                  <Button
                    type="button"
                    disabled={busy}
                    onClick={() => void runDispatch("resend")}
                  >
                    {resendMutation.isPending ? copy.resending : copy.resend}
                  </Button>
                )}
              </div>
            )}

            <p className="text-sm text-muted-foreground">
              {copy.authorizationDescription}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setConfirmAction("renew")}
              >
                {copy.renew}
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="text-destructive hover:text-destructive"
                disabled={busy}
                onClick={() => setConfirmAction("revoke")}
              >
                {copy.revoke}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm font-medium">
              {pending ? copy.pendingTitle : terminalMessage ?? copy.noPending}
            </p>
            {canStartDirectly && (
              <>
                <p className="text-sm text-muted-foreground">
                  {copy.directDescription}
                </p>
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmAction("authorize")}
                >
                  {copy.directAction}
                </Button>
              </>
            )}
          </div>
        )}
      </CardContent>

      <Dialog
        open={Boolean(confirmAction)}
        onOpenChange={(open) => {
          if (!open && !busy) setConfirmAction(null);
        }}
      >
        <DialogContent>
          {confirmAction && (
            <>
              <DialogTitle>{actionCopy[confirmAction].title}</DialogTitle>
              <DialogDescription>
                {actionCopy[confirmAction].description}
              </DialogDescription>
              <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setConfirmAction(null)}
                >
                  {copy.cancel}
                </Button>
                <Button
                  type="button"
                  variant={confirmAction === "reject" || confirmAction === "revoke" ? "destructive" : "default"}
                  disabled={busy}
                  onClick={() => void runAction()}
                >
                  {busy ? copy.updating : actionCopy[confirmAction].submit}
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function SecurityField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 tabular-nums">{value}</dd>
    </div>
  );
}
