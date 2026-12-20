import type { Job, JobPhoto, JobStatus } from "../types/job.types";

export const EMPLOYEE_REQUIRED_PHOTOS_PER_TYPE = 3;

export function getEmployeeJobDetailsScreen(status: JobStatus) {
  if (status === "ASSIGNED") return "assigned" as const;
  if (status === "ACCEPTED") return "accepted" as const;
  if (status === "ON_HOLD") return "on-hold" as const;
  if (status === "IN_PROGRESS") return "in-progress" as const;
  if (
    status === "COMPLETED" ||
    status === "VERIFIED" ||
    status === "APPROVED" ||
    status === "CLOSED"
  ) {
    return "completed" as const;
  }
  return "other" as const;
}

function getValidPhotoCount(
  photos: Array<JobPhoto | null> | undefined,
  photoType: "before" | "after",
) {
  return (photos ?? []).filter(
    (photo) =>
      photo?.photoType === photoType &&
      typeof photo.url === "string" &&
      photo.url.length > 0,
  ).length;
}

export function getEmployeeFieldworkProgress(
  job: Pick<Job, "beforePhotos" | "afterPhotos">,
) {
  const before = Math.min(
    EMPLOYEE_REQUIRED_PHOTOS_PER_TYPE,
    getValidPhotoCount(job.beforePhotos, "before"),
  );
  const after = Math.min(
    EMPLOYEE_REQUIRED_PHOTOS_PER_TYPE,
    getValidPhotoCount(job.afterPhotos, "after"),
  );
  const uploaded = before + after;
  const required = EMPLOYEE_REQUIRED_PHOTOS_PER_TYPE * 2;

  return {
    before,
    after,
    uploaded,
    required,
    percent: Math.round((uploaded / required) * 100),
  };
}

export type EmployeeWorkflowStageState =
  | "not-started"
  | "in-progress"
  | "completed"
  | "needs-attention";

export interface EmployeeWorkflowStage {
  id:
    | "gps"
    | "before"
    | "work"
    | "materials-workers"
    | "after"
    | "review";
  label:
    | "GPS Verification"
    | "Before Photos"
    | "Maintenance Work"
    | "Materials & Additional Workers"
    | "After Photos"
    | "Review & Complete";
  state: EmployeeWorkflowStageState;
}

export function getEmployeeGpsWorkflowStatus({
  isBranchJob,
  hasAtmCoordinates,
  hasCapture,
  isFresh,
  distance,
  isLocating,
  hasError,
}: {
  isBranchJob: boolean;
  hasAtmCoordinates: boolean;
  hasCapture: boolean;
  isFresh: boolean;
  distance: number | null;
  isLocating: boolean;
  hasError: boolean;
}): EmployeeWorkflowStageState {
  if (
    isBranchJob ||
    !hasAtmCoordinates ||
    hasError ||
    (hasCapture &&
      (!isFresh || distance === null || distance > 20))
  ) {
    return "needs-attention";
  }
  if (hasCapture && isFresh && distance !== null && distance <= 20) {
    return "completed";
  }
  return isLocating ? "in-progress" : "not-started";
}

export function getEmployeeWorkflowStages(
  job: Pick<Job, "status" | "beforePhotos" | "afterPhotos">,
): EmployeeWorkflowStage[] {
  const before = getValidPhotoCount(job.beforePhotos, "before");
  const after = getValidPhotoCount(job.afterPhotos, "after");
  const photoState = (count: number): EmployeeWorkflowStageState =>
    count >= EMPLOYEE_REQUIRED_PHOTOS_PER_TYPE
      ? "completed"
      : count > 0
        ? "in-progress"
        : "not-started";

  if (job.status === "COMPLETED" || job.status === "VERIFIED" ||
      job.status === "APPROVED" || job.status === "CLOSED") {
    return [
      { id: "gps", label: "GPS Verification", state: "completed" },
      { id: "before", label: "Before Photos", state: "completed" },
      { id: "work", label: "Maintenance Work", state: "completed" },
      { id: "materials-workers", label: "Materials & Additional Workers", state: "completed" },
      { id: "after", label: "After Photos", state: "completed" },
      { id: "review", label: "Review & Complete", state: "completed" },
    ];
  }

  if (job.status === "ON_HOLD") {
    return [
      { id: "gps", label: "GPS Verification", state: "needs-attention" },
      { id: "before", label: "Before Photos", state: photoState(before) },
      { id: "work", label: "Maintenance Work", state: "in-progress" },
      { id: "materials-workers", label: "Materials & Additional Workers", state: "not-started" },
      { id: "after", label: "After Photos", state: photoState(after) },
      { id: "review", label: "Review & Complete", state: "needs-attention" },
    ];
  }

  if (job.status === "IN_PROGRESS") {
    return [
      { id: "gps", label: "GPS Verification", state: "not-started" },
      { id: "before", label: "Before Photos", state: photoState(before) },
      { id: "work", label: "Maintenance Work", state: "in-progress" },
      { id: "materials-workers", label: "Materials & Additional Workers", state: "not-started" },
      { id: "after", label: "After Photos", state: photoState(after) },
      { id: "review", label: "Review & Complete", state: "needs-attention" },
    ];
  }

  return [
    { id: "gps", label: "GPS Verification", state: "not-started" },
    { id: "before", label: "Before Photos", state: "not-started" },
    { id: "work", label: "Maintenance Work", state: "not-started" },
    { id: "materials-workers", label: "Materials & Additional Workers", state: "not-started" },
    { id: "after", label: "After Photos", state: "not-started" },
    { id: "review", label: "Review & Complete", state: "not-started" },
  ];
}

export function canLoadEmployeeMaterialUsage(status: JobStatus) {
  return status !== "PENDING" && status !== "ASSIGNED";
}

export function getEmployeeMaterialUsageVisibility(
  status: JobStatus,
  usageCount: number,
) {
  return {
    canRecord: status === "IN_PROGRESS",
    showUsage:
      canLoadEmployeeMaterialUsage(status) &&
      Number.isFinite(usageCount) &&
      usageCount > 0,
  };
}
