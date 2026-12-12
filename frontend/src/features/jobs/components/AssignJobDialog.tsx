import { useState, type FormEvent } from "react";
import { isAxiosError } from "axios";
import { toast } from "sonner";
import { getATMDisplayId } from "@/features/atms/atmDisplay.utils";
import { useEmployees } from "@/features/employees/hooks/useEmployees";
import { useRecurringPlans } from "@/features/recurring-maintenance/hooks/useRecurringPlans";
import type { Employee } from "@/services/employee.service";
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
import { useAssignJob } from "../hooks/useAssignJob";
import { useReassignJob } from "../hooks/useReassignJob";
import type { Job } from "../types/job.types";

interface AssignJobDialogProps {
  job: Job;
  onClose: () => void;
}

function getErrorMessage(error: unknown) {
  if (isAxiosError<{ message?: string }>(error)) {
    return error.response?.data?.message || "Unable to update the job assignment.";
  }

  return error instanceof Error
    ? error.message
    : "Unable to update the job assignment.";
}

function getEmployeeDisplayName(employee: Employee) {
  return [employee.userId.firstName, employee.userId.lastName]
    .filter(Boolean)
    .join(" ");
}

export default function AssignJobDialog({
  job,
  onClose,
}: AssignJobDialogProps) {
  const [employeeId, setEmployeeId] = useState("");
  const {
    data: employees = [],
    isLoading: isEmployeesLoading,
    isError: isEmployeesError,
    refetch,
    isFetching,
  } = useEmployees();
  const isRecurringJob = job.recurringMaintenance?.source === "RECURRING";
  const recurringPlanId = job.recurringMaintenance?.planId;
  const {
    data: recurringPlans = [],
    isLoading: isRecurringPlansLoading,
    isError: isRecurringPlansError,
    refetch: refetchRecurringPlans,
    isFetching: isRecurringPlansFetching,
  } = useRecurringPlans(isRecurringJob && Boolean(recurringPlanId));
  const assignMutation = useAssignJob();
  const reassignMutation = useReassignJob();
  const isInitialAssignment = job.status === "PENDING";
  const isPending = assignMutation.isPending || reassignMutation.isPending;
  const [reason, setReason] = useState("");
  const atm =
    typeof job.atmId === "object" && job.atmId !== null ? job.atmId : null;
  const branch =
    typeof job.branchId === "object" && job.branchId !== null
      ? job.branchId
      : null;
  const branchCode = job.branchSnapshot?.branchCode || branch?.branchCode;
  const branchName = job.branchSnapshot?.branchName || branch?.branchName;
  const branchAddress = job.branchSnapshot?.address || branch?.address;
  const branchCity = job.branchSnapshot?.city || branch?.city;
  const isBranchJob =
    job.targetType === "BRANCH" ||
    Boolean(job.branchId || job.branchSnapshot);
  const eligibleEmployees = employees.filter(
    (employee) =>
      employee.status === "active" &&
      employee.userId?.status === "active" &&
      employee.userId.userType === "employee" &&
      Boolean(employee.userId._id),
  );
  const recurringPlan = recurringPlanId
    ? recurringPlans.find((plan) => plan._id === recurringPlanId)
    : undefined;
  const responsibleEmployeeId =
    typeof recurringPlan?.assignedEmployeeId === "string"
      ? recurringPlan.assignedEmployeeId
      : recurringPlan?.assignedEmployeeId?._id;
  const responsibleEmployee = responsibleEmployeeId
    ? eligibleEmployees.find(
        (employee) =>
          employee._id.toLowerCase() === responsibleEmployeeId.toLowerCase(),
      )
    : undefined;
  const assignableEmployees = isRecurringJob
    ? responsibleEmployee
      ? [responsibleEmployee]
      : []
    : eligibleEmployees;
  const jobAssignedUserId =
    typeof job.assignedEmployeeId === "object" &&
    job.assignedEmployeeId !== null
      ? job.assignedEmployeeId._id
      : job.assignedEmployeeId;
  const assignmentDataReady =
    !isEmployeesLoading &&
    !isEmployeesError &&
    (!isRecurringJob ||
      (!isRecurringPlansLoading &&
        !isRecurringPlansFetching &&
        !isRecurringPlansError &&
        Boolean(responsibleEmployee)));
  const currentAssignee = assignableEmployees.find(
    (employee) =>
      employee.userId._id.toLowerCase() === jobAssignedUserId?.toLowerCase(),
  );
  const firstEligibleEmployee = assignableEmployees[0];
  const defaultEmployee = currentAssignee ?? firstEligibleEmployee;
  const selectedEmployee = employeeId
    ? assignableEmployees.find(
        (employee) =>
          employee.userId._id.toLowerCase() === employeeId.toLowerCase(),
      )
    : defaultEmployee;
  const selectedEmployeeId = selectedEmployee?.userId._id ?? "";
  const isUnchangedAssignment =
    !isInitialAssignment &&
    job.status !== "REJECTED" &&
    selectedEmployeeId === jobAssignedUserId;
  const recurringAssignmentMessage = isRecurringJob
    ? !recurringPlanId
      ? "This recurring Job has no plan reference. Assignment is unavailable."
      : isRecurringPlansLoading
        ? "Loading the recurring plan responsibility..."
        : isRecurringPlansError
          ? "Could not load the recurring plan responsibility."
          : !recurringPlan
            ? "The recurring plan for this Job could not be found. Assignment is unavailable."
            : !responsibleEmployeeId
              ? "The recurring plan has no responsible Employee. Assignment is unavailable."
              : !responsibleEmployee
                ? "The responsible Employee is no longer active and eligible. Assignment is unavailable."
                : null
    : null;

  const handleAssign = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (
      !selectedEmployee ||
      isPending ||
      isUnchangedAssignment ||
      (!isInitialAssignment && reason.trim().length < 5)
    ) {
      return;
    }

    const handleSuccess = () => {
      toast.success(
        !isInitialAssignment
          ? `Job ${job.jobNumber || job.jobId} reassigned successfully.`
          : `Job ${job.jobNumber || job.jobId} assigned successfully.`,
      );
      onClose();
    };
    const handleError = (error: Error) => toast.error(getErrorMessage(error));

    if (!isInitialAssignment) {
      reassignMutation.mutate(
        {
          jobId: job._id,
          employeeId: selectedEmployee.userId._id,
          reason: reason.trim(),
        },
        { onSuccess: handleSuccess, onError: handleError },
      );
    } else {
      assignMutation.mutate(
        { jobId: job._id, employeeId: selectedEmployee.userId._id },
        { onSuccess: handleSuccess, onError: handleError },
      );
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !isPending) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogTitle>
          {isInitialAssignment ? "Assign Job" : "Reassign Job"}
        </DialogTitle>
        <DialogDescription className="mt-1">
          {!isInitialAssignment
            ? "Choose an eligible active employee. The current employee is selected by default when eligible."
            : "Select an employee for this pending job."}
        </DialogDescription>

        <div className="mt-4 space-y-2 rounded-lg border bg-muted/30 p-4 text-sm">
          <p>
            <span className="text-muted-foreground">Job ID: </span>
            <span className="font-medium">{job.jobNumber || job.jobId}</span>
          </p>
          <p>
            <span className="text-muted-foreground">Title: </span>
            <span className="font-medium">{job.title}</span>
          </p>
          <p>
            <span className="text-muted-foreground">
              {isBranchJob ? "Branch: " : "ATM: "}
            </span>
            <span className="font-medium">
              {isBranchJob
                ? [branchCode, branchName].filter(Boolean).join(" · ") ||
                  "Branch details unavailable"
                : atm
                  ? [getATMDisplayId(atm), atm.locationName]
                      .filter(Boolean)
                      .join(" · ") || "ATM details unavailable"
                  : "ATM details unavailable"}
            </span>
          </p>
          {isBranchJob && (branchAddress || branchCity) && (
            <p className="text-muted-foreground">
              {[branchAddress, branchCity].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>

        <form onSubmit={handleAssign} className="mt-5 space-y-4">
          <div>
            <label className="mb-2 block text-sm font-medium">Employee</label>
            <Select
              value={selectedEmployeeId || null}
              onValueChange={(value) => setEmployeeId(value ?? "")}
              disabled={
                isEmployeesLoading ||
                isEmployeesError ||
                (isRecurringJob &&
                  (isRecurringPlansLoading ||
                    isRecurringPlansFetching ||
                    isRecurringPlansError ||
                    !responsibleEmployee)) ||
                assignableEmployees.length === 0 ||
                isPending
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue
                  placeholder={
                    isEmployeesLoading ||
                    (isRecurringJob &&
                      (isRecurringPlansLoading || isRecurringPlansFetching))
                      ? "Loading employees..."
                      : isEmployeesError ||
                          (isRecurringJob && isRecurringPlansError)
                        ? "Could not load assignment eligibility"
                        : recurringAssignmentMessage
                          ? "Recurring assignment unavailable"
                          : assignableEmployees.length === 0
                            ? "No active eligible employees"
                            : "Select an employee"
                  }
                >
                  {selectedEmployee
                    ? `${getEmployeeDisplayName(selectedEmployee)} · ${selectedEmployee.employeeCode}`
                    : undefined}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {assignableEmployees.map((employee) => (
                  <SelectItem key={employee._id} value={employee.userId._id}>
                    <span className="font-medium">
                      {getEmployeeDisplayName(employee)}
                    </span>
                    <span className="text-muted-foreground">
                      {employee.employeeCode}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {isRecurringJob && isRecurringPlansFetching && (
            <p className="text-sm text-muted-foreground" role="status">
              Loading recurring plan responsibility...
            </p>
          )}

          {isRecurringJob && isRecurringPlansError && (
            <div className="flex items-center justify-between gap-3 text-sm text-destructive">
              <span>{recurringAssignmentMessage}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void refetchRecurringPlans()}
                disabled={isRecurringPlansFetching}
              >
                {isRecurringPlansFetching ? "Retrying..." : "Retry"}
              </Button>
            </div>
          )}

          {isRecurringJob &&
            recurringAssignmentMessage &&
            !isRecurringPlansLoading &&
            !isRecurringPlansError && (
              <p className="text-sm text-destructive">
                {recurringAssignmentMessage}
              </p>
            )}

          {!isInitialAssignment && (
            <div>
              <label
                htmlFor="job-reassignment-reason"
                className="mb-2 block text-sm font-medium"
              >
                Reassignment reason
              </label>
              <textarea
                id="job-reassignment-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                minLength={5}
                maxLength={1000}
                rows={3}
                required
                disabled={isPending}
                className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              />
              {reason.trim().length > 0 && reason.trim().length < 5 && (
                <p className="mt-1 text-sm text-destructive">
                  Enter at least 5 characters.
                </p>
              )}
              {isUnchangedAssignment && (
                <p className="mt-1 text-sm text-muted-foreground">
                  Choose a different eligible employee to change the assignment.
                </p>
              )}
            </div>
          )}

          {isEmployeesLoading && (
            <div className="space-y-2" role="status">
              <div className="h-4 w-40 animate-pulse rounded bg-muted" />
              <div className="h-9 animate-pulse rounded-lg bg-muted" />
              <p className="sr-only">Loading employees...</p>
            </div>
          )}

          {isEmployeesError && (
            <div className="flex items-center justify-between gap-3 text-sm text-destructive">
              <span>Could not load employees.</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void refetch()}
                disabled={isFetching}
              >
                {isFetching ? "Retrying..." : "Retry"}
              </Button>
            </div>
          )}

          {!isEmployeesLoading &&
            !isEmployeesError &&
            assignmentDataReady &&
            assignableEmployees.length === 0 && (
              <p className="text-sm text-muted-foreground">
                No active, eligible employees are available.
              </p>
            )}

          <div className="flex justify-end gap-2 border-t pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                !selectedEmployee ||
                isPending ||
                !assignmentDataReady ||
                isUnchangedAssignment ||
                (!isInitialAssignment && reason.trim().length < 5)
              }
            >
                {isPending
                  ? !isInitialAssignment
                    ? "Reassigning..."
                    : "Assigning..."
                  : !isInitialAssignment
                    ? "Reassign job"
                    : "Assign job"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
