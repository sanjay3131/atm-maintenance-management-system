import type { JobStatus } from "../types/job.types";

export const EMPLOYEE_JOB_STATUSES = [
  "PENDING",
  "ASSIGNED",
  "ACCEPTED",
  "IN_PROGRESS",
  "ON_HOLD",
  "COMPLETED",
  "VERIFIED",
  "APPROVED",
  "CLOSED",
  "REJECTED",
  "CANCELLED",
] as const satisfies readonly JobStatus[];

export function getEmployeeJobStatusClassName(status: JobStatus) {
  switch (status) {
    case "PENDING":
    case "ASSIGNED":
    case "ON_HOLD":
      return "border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200";
    case "ACCEPTED":
    case "IN_PROGRESS":
      return "border-primary/30 bg-primary/10 text-primary";
    case "COMPLETED":
    case "VERIFIED":
    case "APPROVED":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200";
    case "REJECTED":
    case "CANCELLED":
      return "border-destructive/30 bg-destructive/10 text-destructive";
    default:
      return "border-border bg-muted text-muted-foreground";
  }
}

function isJobStatus(value: string): value is JobStatus {
  return (EMPLOYEE_JOB_STATUSES as readonly string[]).includes(value);
}

export type EmployeeJobStatusFilter =
  | { kind: "all" }
  | { kind: "valid"; status: JobStatus }
  | { kind: "invalid" };

export function parseEmployeeJobStatusFilter(
  value: string | null,
): EmployeeJobStatusFilter {
  if (value === null || value === "") return { kind: "all" };
  return isJobStatus(value)
    ? { kind: "valid", status: value }
    : { kind: "invalid" };
}

export function getEmployeeJobsStatusHref(status?: JobStatus) {
  return status
    ? `/employee/jobs?status=${encodeURIComponent(status)}`
    : "/employee/jobs";
}

export function getEmployeeJobsStatusChange(
  status: JobStatus | "ALL",
  currentPage: number,
) {
  return {
    status,
    page: currentPage === 1 ? currentPage : 1,
  };
}

export function getEmployeeJobsPage(
  currentStatus: string | null,
  requestedStatus: string | null,
  currentPage: number,
) {
  return currentStatus === requestedStatus ? currentPage : 1;
}
