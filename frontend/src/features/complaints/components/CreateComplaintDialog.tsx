import { useEffect, useMemo, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { isAxiosError } from "axios";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ATM } from "@/features/atms/types/atm.types";
import type { Branch } from "@/features/branches/types/branch.types";
import { useCustomers } from "@/features/customers/hooks/useCustomers";
import type { Customer } from "@/features/customers/services/customer.service";
import ComplaintTargetPicker from "./ComplaintTargetPicker";
import { useCreateComplaint } from "../hooks/useCreateComplaint";
import {
  createComplaintSchema,
  type CreateComplaintFormValues,
} from "../types/create-complaint.schema";
import type {
  ComplaintPriority,
  Complaint,
  CreateComplaintData,
} from "../types/complaint.types";

const PRIORITIES: ComplaintPriority[] = [
  "LOW",
  "MEDIUM",
  "HIGH",
  "CRITICAL",
];
const REPORTED_VIA = [
  "phone",
  "email",
  "whatsapp",
  "in_person",
  "other",
] as const;
const NO_CUSTOMER = "NO_CUSTOMER";

const EMPTY_VALUES: CreateComplaintFormValues = {
  title: "",
  natureOfWork: "",
  targetType: "ATM",
  atmId: "",
  branchId: "",
  customerId: "",
  complaintRaisingPersonPhone: "",
  whoToBill: "",
  followUpContactNumber: "",
  address: "",
  reportedBy: "",
  reportedVia: "phone",
  priority: "MEDIUM",
};

type PostCreationChoice = "now" | "later";

function getErrorMessage(error: unknown) {
  if (isAxiosError<{ message?: string }>(error)) {
    return error.response?.data?.message || "Unable to create the complaint.";
  }
  return error instanceof Error
    ? error.message
    : "Unable to create the complaint.";
}

function getCustomerId(atm?: ATM | null) {
  if (!atm?.customer) return undefined;
  return typeof atm.customer === "string" ? atm.customer : atm.customer._id;
}

function getCustomerLabel(customer: Customer) {
  const name = customer.customerName.trim();
  const email = customer.customerEmail.trim();
  if (name && email) return `${name} · ${email}`;
  return name || email || "Customer details unavailable";
}

function formatLabel(value: string) {
  return value
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export default function CreateComplaintDialog({
  open,
  onOpenChange,
  onPostCreationChoice,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPostCreationChoice: (
    complaint: Complaint,
    choice: PostCreationChoice,
  ) => void;
}) {
  const {
    data: customers = [],
    isLoading: isLoadingCustomers,
    isError: isCustomersError,
  } = useCustomers();
  const [selectedATMRecord, setSelectedATMRecord] = useState<ATM | null>(null);
  const [selectedBranchRecord, setSelectedBranchRecord] =
    useState<Branch | null>(null);
  const createMutation = useCreateComplaint();
  const [submitError, setSubmitError] = useState("");
  const [createdComplaint, setCreatedComplaint] = useState<Complaint | null>(
    null,
  );
  const submissionInProgress = useRef(false);
  const choiceHandled = useRef(false);
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<CreateComplaintFormValues>({
    resolver: zodResolver(createComplaintSchema),
    defaultValues: EMPTY_VALUES,
  });
  const targetType = watch("targetType");
  const selectedATMId = watch("atmId");
  const selectedBranchId = watch("branchId");
  const selectedCustomerId = watch("customerId");
  const selectedATM =
    selectedATMRecord?._id === selectedATMId ? selectedATMRecord : null;
  const selectedBranch =
    selectedBranchRecord?._id === selectedBranchId
      ? selectedBranchRecord
      : null;
  const associatedCustomerId = getCustomerId(selectedATM);
  const associatedCustomer = customers.find(
    (customer) => customer._id === associatedCustomerId,
  );
  const customerOptions = useMemo(
    () =>
      associatedCustomerId
        ? customers.filter((customer) => customer._id === associatedCustomerId)
        : customers,
    [associatedCustomerId, customers],
  );
  const selectedCustomer = customerOptions.find(
    (customer) => customer._id === selectedCustomerId,
  );

  useEffect(() => {
    if (open) {
      reset(EMPTY_VALUES);
      setSubmitError("");
      setCreatedComplaint(null);
      setSelectedATMRecord(null);
      setSelectedBranchRecord(null);
      submissionInProgress.current = false;
      choiceHandled.current = false;
    }
  }, [open, reset]);

  useEffect(() => {
    if (!selectedATMId || isLoadingCustomers || isCustomersError) return;

    const linkedCustomerId = getCustomerId(selectedATM);
    if (!linkedCustomerId) return;

    const matchingCustomer = customers.find(
      (customer) => customer._id === linkedCustomerId,
    );
    setValue("customerId", matchingCustomer?._id ?? "", {
      shouldValidate: true,
    });
  }, [
    customers,
    isCustomersError,
    isLoadingCustomers,
    selectedATM,
    selectedATMId,
    setValue,
  ]);

  const handleATMChange = (atm: ATM | null) => {
    const atmId = atm?._id ?? "";
    setSelectedATMRecord(atm);
    const linkedCustomerId = getCustomerId(atm);
    const matchedCustomer = customers.find(
      (customer) => customer._id === linkedCustomerId,
    );

    setValue("atmId", atmId, {
      shouldDirty: true,
      shouldTouch: true,
      shouldValidate: true,
    });
    setValue("customerId", matchedCustomer?._id ?? "", {
      shouldDirty: true,
      shouldValidate: true,
    });
  };

  const handleBranchChange = (branch: Branch | null) => {
    setSelectedBranchRecord(branch);
    setValue("branchId", branch?._id ?? "", {
      shouldDirty: true,
      shouldTouch: true,
      shouldValidate: true,
    });
  };

  const handleTargetTypeChange = (value: string | null) => {
    if (value !== "ATM" && value !== "BRANCH") return;
    setValue("targetType", value, {
      shouldDirty: true,
      shouldTouch: true,
      shouldValidate: true,
    });
    setValue("atmId", "", { shouldDirty: true, shouldValidate: true });
    setValue("branchId", "", { shouldDirty: true, shouldValidate: true });
    setValue("customerId", "", { shouldDirty: true, shouldValidate: true });
    setSelectedATMRecord(null);
    setSelectedBranchRecord(null);
  };

  const onSubmit = async (values: CreateComplaintFormValues) => {
    if (submissionInProgress.current || createdComplaint) return;

    const optionalFields = {
      ...(values.complaintRaisingPersonPhone
        ? { complaintRaisingPersonPhone: values.complaintRaisingPersonPhone }
        : {}),
      ...(values.whoToBill ? { whoToBill: values.whoToBill } : {}),
      ...(values.followUpContactNumber
        ? { followUpContactNumber: values.followUpContactNumber }
        : {}),
      ...(values.address ? { address: values.address } : {}),
    };
    const sharedPayload = {
      title: values.title,
      natureOfWork: values.natureOfWork,
      ...optionalFields,
      reportedBy: values.reportedBy,
      reportedVia: values.reportedVia,
      priority: values.priority,
    };

    let payload: CreateComplaintData;
    if (values.targetType === "ATM") {
      const atm = selectedATMRecord;
      if (!atm || atm._id !== values.atmId) {
        setSubmitError(
          "The selected ATM is unavailable. Choose an available ATM.",
        );
        return;
      }

      const customer = values.customerId
        ? customerOptions.find((option) => option._id === values.customerId)
        : undefined;
      if (values.customerId && !customer) {
        setSubmitError(
          "The selected Customer is unavailable for this ATM. Choose a valid Customer or clear the selection.",
        );
        return;
      }

      const linkedCustomerId = getCustomerId(atm);
      if (linkedCustomerId && customer && customer._id !== linkedCustomerId) {
        setSubmitError("The Customer must match the selected ATM.");
        return;
      }

      payload = {
        ...sharedPayload,
        targetType: "ATM",
        atmId: atm._id,
        ...(customer ? { customerId: customer._id } : {}),
      };
    } else {
      const branch = selectedBranchRecord;
      if (
        !branch ||
        branch._id !== values.branchId ||
        !branch.isActive ||
        branch.isDeleted
      ) {
        setSubmitError(
          "The selected Branch is unavailable. Choose an active Branch.",
        );
        return;
      }
      payload = {
        ...sharedPayload,
        targetType: "BRANCH",
        branchId: branch._id,
      };
    }

    setSubmitError("");
    submissionInProgress.current = true;
    try {
      const complaint = await createMutation.mutateAsync(payload);
      toast.success(
        `Complaint ${complaint.complaintNumber || "created"} successfully.`,
      );
      setCreatedComplaint(complaint);
    } catch (error) {
      submissionInProgress.current = false;
      const message = getErrorMessage(error);
      setSubmitError(message);
      toast.error(message);
    }
  };

  const handlePostCreationChoice = (choice: PostCreationChoice) => {
    if (!createdComplaint || choiceHandled.current) return;
    choiceHandled.current = true;
    onOpenChange(false);
    onPostCreationChoice(createdComplaint, choice);
  };

  const isPending = createMutation.isPending;
  const customerItems = [
    { value: NO_CUSTOMER, label: "No customer" },
    ...customerOptions.map((customer) => ({
      value: customer._id,
      label: getCustomerLabel(customer),
    })),
  ];

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!isPending) onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <div className="space-y-2" hidden={Boolean(createdComplaint)}>
          <DialogTitle>Create Complaint</DialogTitle>
          <DialogDescription>
            Record a complaint for an ATM or Branch. Job creation and linking
            are handled separately.
          </DialogDescription>
        </div>

        <form
          onSubmit={handleSubmit(onSubmit)}
          className="mt-5 space-y-4"
          noValidate
          hidden={Boolean(createdComplaint)}
        >
          <div>
            <label
              htmlFor="complaint-create-title"
              className="mb-2 block text-sm font-medium"
            >
              Title
            </label>
            <input
              id="complaint-create-title"
              {...register("title")}
              maxLength={200}
              aria-invalid={Boolean(errors.title)}
              disabled={isPending}
              className="h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            />
            {errors.title && (
              <p className="mt-1 text-sm text-destructive">
                {errors.title.message}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="complaint-create-nature-of-work"
              className="mb-2 block text-sm font-medium"
            >
              Nature of Work
            </label>
            <textarea
              id="complaint-create-nature-of-work"
              {...register("natureOfWork")}
              maxLength={2000}
              rows={4}
              aria-invalid={Boolean(errors.natureOfWork)}
              disabled={isPending}
              className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            />
            {errors.natureOfWork && (
              <p className="mt-1 text-sm text-destructive">
                {errors.natureOfWork.message}
              </p>
            )}
          </div>

          <div>
            <fieldset disabled={isPending}>
            <legend className="mb-2 text-sm font-medium">Complaint target</legend>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
              {(["ATM", "BRANCH"] as const).map((value) => (
                <button key={value} type="button" aria-pressed={targetType === value}
                  className="min-h-10 rounded-md text-sm font-medium text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm"
                  onClick={() => {
                    if (targetType === value) return;
                    handleTargetTypeChange(value);
                  }}>
                  {value === "ATM" ? "ATM" : "Branch"}
                </button>
              ))}
            </div>
          </fieldset>
          </div>

          <ComplaintTargetPicker
            targetType={targetType}
            selectedATM={selectedATM}
            selectedBranch={selectedBranch}
            onATMChange={handleATMChange}
            onBranchChange={handleBranchChange}
            atmError={errors.atmId?.message}
            branchError={errors.branchId?.message}
            disabled={isPending}
          />

          {targetType === "ATM" && (
            <div>
              <label className="mb-2 block text-sm font-medium">
                Customer
              </label>
              <Select
                value={selectedCustomerId || null}
                items={customerItems}
                onValueChange={(value) =>
                  setValue(
                    "customerId",
                    value === NO_CUSTOMER ? "" : (value ?? ""),
                    {
                      shouldDirty: true,
                      shouldTouch: true,
                      shouldValidate: true,
                    },
                  )
                }
                disabled={
                  isPending ||
                  !selectedATMId ||
                  isLoadingCustomers ||
                  isCustomersError ||
                  Boolean(associatedCustomerId)
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue
                    placeholder={
                      !selectedATMId
                        ? "Select an ATM first"
                        : isLoadingCustomers
                          ? "Loading customers..."
                          : isCustomersError
                            ? "Customer list unavailable"
                            : "No customer"
                    }
                  >
                    {selectedCustomer
                      ? getCustomerLabel(selectedCustomer)
                      : undefined}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_CUSTOMER}>No customer</SelectItem>
                  {customerOptions.map((customer) => (
                    <SelectItem key={customer._id} value={customer._id}>
                      {getCustomerLabel(customer)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {associatedCustomerId &&
                !associatedCustomer &&
                !isLoadingCustomers && (
                  <p className="mt-1 text-sm text-amber-700" role="status">
                    This ATM has an associated Customer that is not available
                    in the current Customer list.
                  </p>
                )}
              {isCustomersError && (
                <p className="mt-1 text-sm text-destructive">
                  Customer options could not be loaded.
                </p>
              )}
              {errors.customerId && (
                <p className="mt-1 text-sm text-destructive">
                  {errors.customerId.message}
                </p>
              )}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="complaint-raising-person-phone"
                className="mb-2 block text-sm font-medium"
              >
                Complaint Raising Person Phone
              </label>
              <input
                id="complaint-raising-person-phone"
                type="tel"
                {...register("complaintRaisingPersonPhone")}
                maxLength={50}
                disabled={isPending}
                className="h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              />
            </div>
            <div>
              <label
                htmlFor="complaint-who-to-bill"
                className="mb-2 block text-sm font-medium"
              >
                Who to Bill
              </label>
              <input
                id="complaint-who-to-bill"
                {...register("whoToBill")}
                maxLength={200}
                disabled={isPending}
                className="h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              />
            </div>
            <div>
              <label
                htmlFor="complaint-follow-up-contact"
                className="mb-2 block text-sm font-medium"
              >
                Follow-up Contact Number
              </label>
              <input
                id="complaint-follow-up-contact"
                type="tel"
                {...register("followUpContactNumber")}
                maxLength={50}
                disabled={isPending}
                className="h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              />
            </div>
            <div>
              <label
                htmlFor="complaint-address"
                className="mb-2 block text-sm font-medium"
              >
                Address
              </label>
              <textarea
                id="complaint-address"
                {...register("address")}
                maxLength={1000}
                rows={2}
                disabled={isPending}
                className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="complaint-create-reported-by"
                className="mb-2 block text-sm font-medium"
              >
                Reported by
              </label>
              <input
                id="complaint-create-reported-by"
                {...register("reportedBy")}
                maxLength={100}
                aria-invalid={Boolean(errors.reportedBy)}
                disabled={isPending}
                className="h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              />
              {errors.reportedBy && (
                <p className="mt-1 text-sm text-destructive">
                  {errors.reportedBy.message}
                </p>
              )}
            </div>

            <div>
              <label className="mb-2 block text-sm font-medium">
                Reported via
              </label>
              <Select
                value={watch("reportedVia")}
                items={REPORTED_VIA.map((value) => ({
                  value,
                  label: formatLabel(value),
                }))}
                onValueChange={(value) =>
                  setValue(
                    "reportedVia",
                    (value as CreateComplaintFormValues["reportedVia"]) ??
                      "phone",
                    { shouldDirty: true, shouldValidate: true },
                  )
                }
                disabled={isPending}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REPORTED_VIA.map((value) => (
                    <SelectItem key={value} value={value}>
                      {formatLabel(value)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.reportedVia && (
                <p className="mt-1 text-sm text-destructive">
                  {errors.reportedVia.message}
                </p>
              )}
            </div>
          </div>

          <div>
            <label className="mb-2 block text-sm font-medium">Priority</label>
            <Select
              value={watch("priority")}
              items={PRIORITIES.map((value) => ({
                value,
                label: formatLabel(value),
              }))}
              onValueChange={(value) =>
                setValue(
                  "priority",
                  (value as ComplaintPriority | null) ?? "MEDIUM",
                  { shouldDirty: true, shouldValidate: true },
                )
              }
              disabled={isPending}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PRIORITIES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {formatLabel(value)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.priority && (
              <p className="mt-1 text-sm text-destructive">
                {errors.priority.message}
              </p>
            )}
          </div>

          {submitError && (
            <p
              className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
              role="alert"
            >
              {submitError}
            </p>
          )}

          <div className="flex justify-end gap-2 border-t pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isPending}
            >
              {isPending ? "Creating..." : "Create Complaint"}
            </Button>
          </div>
        </form>

        {createdComplaint && (
          <div className="space-y-5">
            <div className="space-y-2">
              <DialogTitle>Complaint submitted successfully.</DialogTitle>
              <DialogDescription>
                What would you like to do next?
              </DialogDescription>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => handlePostCreationChoice("later")}
              >
                Create Job Later
              </Button>
              <Button
                type="button"
                onClick={() => handlePostCreationChoice("now")}
              >
                Create Job Now
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
