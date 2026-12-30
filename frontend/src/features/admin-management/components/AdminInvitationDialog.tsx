import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useCreateAdminInvitation } from "../admin-management.hooks";
import {
  adminInvitationSchema,
  type AdminInvitationFormValues,
  type ValidAdminInvitation,
} from "../admin-management.schema";
import { getAdminManagementErrorMessage } from "../admin-management.utils";

export default function AdminInvitationDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const mutation = useCreateAdminInvitation();
  const [serverError, setServerError] = useState("");
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<
    AdminInvitationFormValues,
    unknown,
    ValidAdminInvitation
  >({
    resolver: zodResolver(adminInvitationSchema),
    defaultValues: {
      firstName: "",
      lastName: "",
      email: "",
      phoneNumber: "",
    },
  });

  const submit = async (values: ValidAdminInvitation) => {
    setServerError("");
    try {
      await mutation.mutateAsync({
        role: "admin",
        user: {
          firstName: values.firstName,
          lastName: values.lastName,
          email: values.email,
          phoneNumber: values.phoneNumber,
        },
      });
      toast.success(
        "Invitation email sent. The recipient must verify their email and create their own password.",
      );
      onOpenChange(false);
    } catch (error) {
      const message = getAdminManagementErrorMessage(
        error,
        "The Admin invitation could not be created.",
      );
      setServerError(message);
      toast.error(message);
    }
  };

  const busy = mutation.isPending || isSubmitting;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (busy) return;
        if (nextOpen) {
          setServerError("");
          reset();
        }
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-xl overflow-y-auto">
        <DialogTitle>Add Admin</DialogTitle>
        <DialogDescription>
          Send a secure invitation. The recipient verifies their email and
          chooses a password; no password is created here.
        </DialogDescription>
        <form
          className="mt-5 space-y-4"
          noValidate
          onSubmit={handleSubmit(submit)}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1.5 text-sm font-medium">
              First name
              <input
                autoComplete="given-name"
                aria-invalid={Boolean(errors.firstName)}
                aria-describedby={
                  errors.firstName ? "admin-first-name-error" : undefined
                }
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-normal"
                {...register("firstName")}
              />
              {errors.firstName && (
                <span
                  id="admin-first-name-error"
                  className="block text-sm text-destructive"
                >
                  {errors.firstName.message}
                </span>
              )}
            </label>
            <label className="space-y-1.5 text-sm font-medium">
              Last name <span className="font-normal text-muted-foreground">(optional)</span>
              <input
                autoComplete="family-name"
                aria-invalid={Boolean(errors.lastName)}
                aria-describedby={
                  errors.lastName ? "admin-last-name-error" : undefined
                }
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-normal"
                {...register("lastName")}
              />
              {errors.lastName && (
                <span
                  id="admin-last-name-error"
                  className="block text-sm text-destructive"
                >
                  {errors.lastName.message}
                </span>
              )}
            </label>
            <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
              Email address
              <input
                autoComplete="email"
                type="email"
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? "admin-email-error" : undefined}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-normal"
                {...register("email")}
              />
              {errors.email && (
                <span
                  id="admin-email-error"
                  className="block text-sm text-destructive"
                >
                  {errors.email.message}
                </span>
              )}
            </label>
            <label className="space-y-1.5 text-sm font-medium sm:col-span-2">
              Phone number
              <input
                autoComplete="tel"
                type="tel"
                aria-invalid={Boolean(errors.phoneNumber)}
                aria-describedby={
                  errors.phoneNumber ? "admin-phone-error" : undefined
                }
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm font-normal"
                {...register("phoneNumber")}
              />
              {errors.phoneNumber && (
                <span
                  id="admin-phone-error"
                  className="block text-sm text-destructive"
                >
                  {errors.phoneNumber.message}
                </span>
              )}
              <span className="block text-xs text-muted-foreground">
                Use 10–20 digits, spaces, or standard phone punctuation.
              </span>
            </label>
          </div>

          {serverError && (
            <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive" role="alert">
              {serverError}
            </p>
          )}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Sending invitation…" : "Send invitation"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
