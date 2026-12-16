import { getATMDisplayId } from "../../atms/atmDisplay.utils.ts";
import type { Job } from "../types/job.types";

type EmployeeJobTargetInput = Pick<
  Job,
  "targetType" | "atmId" | "branchId" | "branchSnapshot"
>;

export function getEmployeeJobTargetDetails(job: EmployeeJobTargetInput) {
  const branch =
    typeof job.branchId === "object" && job.branchId !== null
      ? job.branchId
      : null;

  if (
    job.targetType === "BRANCH" ||
    (job.targetType !== "ATM" && (job.branchId || job.branchSnapshot))
  ) {
    const snapshot = job.branchSnapshot;
    const name = snapshot?.branchName || branch?.branchName || null;
    const code = snapshot?.branchCode || branch?.branchCode || null;

    return {
      type: "BRANCH" as const,
      identity: code,
      name,
      address: snapshot?.address || branch?.address || null,
      city: snapshot?.city || branch?.city || null,
      bankName: snapshot?.bankName || null,
    };
  }

  const atm =
    typeof job.atmId === "object" && job.atmId !== null ? job.atmId : null;

  return {
    type: "ATM" as const,
    identity: getATMDisplayId(atm) || null,
    name: atm?.locationName || null,
    address:
      atm?.address && atm.address !== atm.locationName ? atm.address : null,
    city: null,
    bankName: atm?.bank || null,
  };
}

