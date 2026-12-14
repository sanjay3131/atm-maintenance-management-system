import type { Complaint } from "../types/complaint.types";

interface ComplaintCreateJobContextFields {
  complaintId: string;
  title?: string;
  description?: string;
}

export type ComplaintCreateJobContext =
  | (ComplaintCreateJobContextFields & {
      targetType: "ATM";
      atmId: string;
      branchId?: never;
    })
  | (ComplaintCreateJobContextFields & {
      targetType: "BRANCH";
      branchId: string;
      atmId?: never;
    });

function getReferenceId(
  value: string | { _id?: string } | null | undefined,
) {
  return typeof value === "string" ? value : value?._id;
}

export function getComplaintCreateJobContext(
  complaint: Complaint,
): ComplaintCreateJobContext | null {
  const atmId = getReferenceId(complaint.atmId);
  const branchId = getReferenceId(complaint.branchId);
  const targetType =
    complaint.targetType ?? (atmId ? "ATM" : branchId ? "BRANCH" : undefined);

  const fields: ComplaintCreateJobContextFields = {
    complaintId: complaint._id,
    title: complaint.title ?? "",
    description: complaint.natureOfWork ?? complaint.description ?? "",
  };

  if (targetType === "ATM" && atmId && !branchId) {
    return { ...fields, targetType, atmId };
  }
  if (targetType === "BRANCH" && branchId && !atmId) {
    return { ...fields, targetType, branchId };
  }
  return null;
}

export function getComplaintCreateJobContextFromRouteState(
  state: unknown,
): ComplaintCreateJobContext | null {
  if (typeof state !== "object" || state === null) return null;
  const context = (state as Record<string, unknown>).createJobContext;
  if (typeof context !== "object" || context === null) return null;

  const {
    targetType: requestedTargetType,
    atmId,
    branchId,
    complaintId,
    title,
    description,
  } = context as Record<string, unknown>;
  if (typeof complaintId !== "string") return null;

  const fields: ComplaintCreateJobContextFields = {
    complaintId,
    ...(typeof title === "string" ? { title } : {}),
    ...(typeof description === "string" ? { description } : {}),
  };
  const targetType =
    requestedTargetType ?? (typeof atmId === "string" ? "ATM" : undefined);

  if (targetType === "ATM" && typeof atmId === "string" && !branchId) {
    return { ...fields, targetType, atmId };
  }
  if (
    targetType === "BRANCH" &&
    typeof branchId === "string" &&
    !atmId
  ) {
    return { ...fields, targetType, branchId };
  }
  return null;
}
