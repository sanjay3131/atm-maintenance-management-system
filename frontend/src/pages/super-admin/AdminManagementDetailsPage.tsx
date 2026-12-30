import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { ArrowLeft, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  useAdminAccount,
  useAdminInvitations,
  useUpdateAdminAccount,
  useUpdateAdminAccountStatus,
} from "@/features/admin-management/admin-management.hooks";
import type {
  AdminAccount,
  AdminProfileUpdate,
} from "@/features/admin-management/admin-management.types";
import {
  adminProfileSchema,
  type AdminProfileFormValues,
  type ValidAdminProfile,
} from "@/features/admin-management/admin-profile.schema";
import PasswordResetAuthorizationPanel from "@/features/admin-management/components/PasswordResetAuthorizationPanel";
import {
  accountStatusLabel,
  formatAdminManagementDate,
  getAdminManagementErrorMessage,
  isOpenActivationPending,
  canActivateInactiveAdmin,
} from "@/features/admin-management/admin-management.utils";

function AccountStatus({ status }: { status: string }) {
  const classes =
    status === "active"
      ? "bg-emerald-100 text-emerald-950 dark:bg-emerald-950 dark:text-emerald-200"
      : status === "inactive"
        ? "bg-muted text-muted-foreground"
        : status === "blocked"
          ? "bg-rose-100 text-rose-950 dark:bg-rose-950 dark:text-rose-200"
          : "bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-200";
  return (
    <span className={`inline-flex min-h-6 items-center rounded px-2 text-xs font-medium ${classes}`}>
      {accountStatusLabel(status)}
    </span>
  );
}

export default function AdminManagementDetailsPage() {
  const { adminId } = useParams<{ adminId: string }>();
  const navigate = useNavigate();
  const accountQuery = useAdminAccount(adminId ?? null);
  const account = accountQuery.data;
  const invitationsQuery = useAdminInvitations(account?.status === "inactive");
  const statusMutation = useUpdateAdminAccountStatus();
  const [editing, setEditing] = useState(false);
  const [statusConfirmationOpen, setStatusConfirmationOpen] = useState(false);
  const [statusError, setStatusError] = useState("");

  if (accountQuery.isLoading) {
    return (
      <main className="min-h-full bg-gray-50 p-3 dark:bg-background sm:p-5 lg:p-6">
        <div className="mx-auto max-w-[1600px] rounded-xl border border-border bg-background p-6 dark:bg-card">
          <p role="status" className="text-sm text-muted-foreground">
            Loading Admin account…
          </p>
        </div>
      </main>
    );
  }

  if (accountQuery.isError || !account) {
    return (
      <main className="min-h-full bg-gray-50 p-3 dark:bg-background sm:p-5 lg:p-6">
        <div className="mx-auto max-w-[1600px] space-y-4 rounded-xl border border-border bg-background p-6 dark:bg-card">
          <Button type="button" variant="ghost" onClick={() => navigate("/super-admin/admins")}>
            <ArrowLeft aria-hidden="true" />
            Admin Management
          </Button>
          <div>
            <h1 className="text-xl font-semibold">Admin details unavailable</h1>
            <p className="mt-2 text-sm text-destructive" role="alert">
              {getAdminManagementErrorMessage(
                accountQuery.error,
                "The Admin account could not be loaded.",
              )}
            </p>
          </div>
          <Button type="button" variant="outline" onClick={() => void accountQuery.refetch()}>
            Retry
          </Button>
        </div>
      </main>
    );
  }

  const isPendingActivation =
    invitationsQuery.isSuccess &&
    isOpenActivationPending(invitationsQuery.data, account.email);
  const canActivate = canActivateInactiveAdmin({
    status: account.status,
    invitationsLoaded: invitationsQuery.isSuccess,
    hasOpenActivationPending: isPendingActivation,
  });
  const nextStatus =
    account.status === "active"
      ? "inactive"
      : account.status === "inactive" && canActivate
        ? "active"
        : null;

  const changeStatus = async () => {
    if (!adminId || !nextStatus) return;
    setStatusError("");
    try {
      await statusMutation.mutateAsync({ id: adminId, status: nextStatus });
      toast.success(
        nextStatus === "active"
          ? "Admin account activated."
          : "Admin account deactivated.",
      );
      setStatusConfirmationOpen(false);
    } catch (error) {
      const message = getAdminManagementErrorMessage(
        error,
        "The Admin account status could not be updated.",
      );
      setStatusError(message);
      toast.error(message);
    }
  };

  return (
    <main className="min-h-full bg-gray-50 p-3 text-foreground dark:bg-background sm:p-5 lg:p-6">
      <div className="mx-auto max-w-[1600px] space-y-6 rounded-xl border border-border bg-background p-4 dark:bg-card sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-3">
            <Button
              type="button"
              variant="ghost"
              className="-ml-2 min-h-10"
              onClick={() => navigate("/super-admin/admins")}
            >
              <ArrowLeft aria-hidden="true" />
              Admin Management
            </Button>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">
                {[account.firstName, account.lastName].filter(Boolean).join(" ")}
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">{account.email}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setEditing(true)}>
              <Pencil aria-hidden="true" />
              Edit details
            </Button>
            {nextStatus && (
              <Button
                type="button"
                variant={nextStatus === "inactive" ? "destructive" : "default"}
                disabled={statusMutation.isPending}
                onClick={() => setStatusConfirmationOpen(true)}
              >
                {nextStatus === "active" ? "Activate account" : "Deactivate account"}
              </Button>
            )}
          </div>
        </div>

        {account.status === "inactive" && !canActivate && (
          <p className="rounded-md bg-muted p-3 text-sm text-muted-foreground" role="status">
            {invitationsQuery.isError
              ? "Activation is unavailable until pending invitation status can be verified."
              : invitationsQuery.isLoading
                ? "Checking whether this Admin still has an unfinished invitation…"
                : isPendingActivation
                  ? "This historical account has verified setup awaiting recovery. Use the invitation recovery action instead of activating it manually."
                  : "This account is not eligible for activation."}
          </p>
        )}

        {statusError && (
          <p className="text-sm text-destructive" role="alert">{statusError}</p>
        )}

        <div className="grid gap-4 xl:grid-cols-2">
          <Card className="shadow-none">
            <CardHeader className="p-5 pb-3">
              <CardTitle className="text-base">Personal information</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 p-5 pt-0 sm:grid-cols-2">
              <DetailField label="First name" value={account.firstName} />
              <DetailField label="Last name" value={account.lastName || "—"} />
              <DetailField label="Email address" value={account.email} />
              <DetailField label="Phone number" value={account.phoneNumber || "—"} />
            </CardContent>
          </Card>

          <Card className="shadow-none">
            <CardHeader className="p-5 pb-3">
              <CardTitle className="text-base">Account information</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 p-5 pt-0 sm:grid-cols-2">
              <DetailField label="Account role" value="Admin" />
              <div>
                <dt className="text-xs text-muted-foreground">Account status</dt>
                <dd className="mt-1"><AccountStatus status={account.status} /></dd>
              </div>
              <DetailField
                label="Email verification"
                value={
                  account.emailVerified === undefined
                    ? "—"
                    : account.emailVerified
                      ? "Verified"
                      : "Not verified"
                }
              />
              <DetailField
                label="Created"
                value={formatAdminManagementDate(account.createdAt)}
              />
              <DetailField
                label="Last updated"
                value={formatAdminManagementDate(account.updatedAt)}
              />
            </CardContent>
          </Card>
        </div>

        <PasswordResetAuthorizationPanel
          account={{
            ...account,
            name: [account.firstName, account.lastName]
              .filter(Boolean)
              .join(" "),
            targetRole: "admin",
          }}
        />
      </div>

      {editing && (
        <EditAdminDialog
          admin={account}
          onClose={() => setEditing(false)}
        />
      )}

      <Dialog
        open={statusConfirmationOpen}
        onOpenChange={(open) => {
          if (!open && !statusMutation.isPending) {
            setStatusConfirmationOpen(false);
            setStatusError("");
          }
        }}
      >
        <DialogContent>
          <DialogTitle>
            {nextStatus === "inactive" ? "Deactivate Admin account?" : "Activate Admin account?"}
          </DialogTitle>
          <DialogDescription>
            {nextStatus === "inactive"
              ? `The account for ${account.firstName} ${account.lastName ?? ""} will be marked inactive. Sign-in and protected API access will be denied until it is reactivated. This does not delete the account.`
              : `The account for ${account.firstName} ${account.lastName ?? ""} will be marked active and may sign in.`}
          </DialogDescription>
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              disabled={statusMutation.isPending}
              onClick={() => setStatusConfirmationOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={nextStatus === "inactive" ? "destructive" : "default"}
              disabled={!nextStatus || statusMutation.isPending}
              onClick={() => void changeStatus()}
            >
              {statusMutation.isPending
                ? "Updating…"
                : nextStatus === "inactive"
                  ? "Deactivate account"
                  : "Activate account"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </main>
  );
}

function EditAdminDialog({
  admin,
  onClose,
}: {
  admin: AdminAccount;
  onClose: () => void;
}) {
  const mutation = useUpdateAdminAccount();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<AdminProfileFormValues, unknown, ValidAdminProfile>({
    resolver: zodResolver(adminProfileSchema),
    defaultValues: {
      firstName: admin.firstName,
      lastName: admin.lastName ?? "",
      phoneNumber: admin.phoneNumber,
    },
  });

  const submit = async (values: ValidAdminProfile) => {
    try {
      const payload: AdminProfileUpdate & { id: string } = {
        id: admin._id,
        firstName: values.firstName,
        lastName: values.lastName,
        phoneNumber: values.phoneNumber,
      };
      await mutation.mutateAsync(payload);
      toast.success("Admin details updated.");
      onClose();
    } catch (error) {
      toast.error(
        getAdminManagementErrorMessage(
          error,
          "Admin details could not be updated.",
        ),
      );
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) onClose();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-xl overflow-y-auto">
        <DialogTitle>Edit Admin details</DialogTitle>
        <DialogDescription>
          Role and email are read-only. Email changes are unavailable until a verified email-change workflow exists.
        </DialogDescription>
        <form className="mt-5 space-y-4" noValidate onSubmit={handleSubmit(submit)}>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1.5 text-sm font-medium">
              First name
              <input
                autoComplete="given-name"
                aria-invalid={Boolean(errors.firstName)}
                aria-describedby={errors.firstName ? "edit-first-name-error" : undefined}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-normal"
                {...register("firstName")}
              />
              {errors.firstName && (
                <span id="edit-first-name-error" className="block text-sm text-destructive">
                  {errors.firstName.message}
                </span>
              )}
            </label>
            <label className="space-y-1.5 text-sm font-medium">
              Last name
              <input
                autoComplete="family-name"
                aria-invalid={Boolean(errors.lastName)}
                aria-describedby={errors.lastName ? "edit-last-name-error" : undefined}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-normal"
                {...register("lastName")}
              />
              {errors.lastName && (
                <span id="edit-last-name-error" className="block text-sm text-destructive">
                  {errors.lastName.message}
                </span>
              )}
            </label>
            <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
              Email address
              <input
                value={admin.email}
                readOnly
                aria-readonly="true"
                className="h-10 w-full rounded-md border border-input bg-muted px-3 text-sm font-normal text-muted-foreground"
              />
            </label>
            <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
              Phone number
              <input
                autoComplete="tel"
                type="tel"
                aria-invalid={Boolean(errors.phoneNumber)}
                aria-describedby={errors.phoneNumber ? "edit-phone-error" : undefined}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-normal"
                {...register("phoneNumber")}
              />
              {errors.phoneNumber && (
                <span id="edit-phone-error" className="block text-sm text-destructive">
                  {errors.phoneNumber.message}
                </span>
              )}
            </label>
            <div className="sm:col-span-2">
              <span className="block text-sm font-medium">Role</span>
              <span className="mt-1 block text-sm text-muted-foreground">Admin — read-only</span>
            </div>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" disabled={mutation.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </form>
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
