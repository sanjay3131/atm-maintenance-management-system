import { getATMDisplayId } from "../../atms/atmDisplay.utils.ts";
import type { EmployeeTranslationKey } from "../../employee-portal/i18n";
import type { Job } from "../types/job.types";

type EmployeeJobTargetInput = Pick<
  Job,
  "targetType" | "atmId" | "branchId" | "branchSnapshot"
>;

export interface EmployeeJobGpsTarget {
  targetType: "ATM" | "BRANCH";
  targetName: "ATM" | "Branch";
  targetId: string;
  latitude: number;
  longitude: number;
  locationSource:
    | "ATM_CURRENT"
    | "BRANCH_SNAPSHOT"
    | "BRANCH_CURRENT_FALLBACK";
}

export type EmployeeJobGpsTargetResolution =
  | {
      target: EmployeeJobGpsTarget;
      error?: never;
      locationUnconfigured?: false;
    }
  | {
      target?: never;
      error: EmployeeTranslationKey;
      locationUnconfigured?: boolean;
      targetId?: string;
    };

type GeoJsonPoint = {
  type?: string;
  coordinates?: number[];
};

export const isValidJobGpsPoint = (
  location: GeoJsonPoint | null | undefined,
): location is { type: "Point"; coordinates: [number, number] } =>
  location?.type === "Point" &&
  Array.isArray(location.coordinates) &&
  location.coordinates.length === 2 &&
  Number.isFinite(location.coordinates[0]) &&
  Number.isFinite(location.coordinates[1]) &&
  location.coordinates[0] >= -180 &&
  location.coordinates[0] <= 180 &&
  location.coordinates[1] >= -90 &&
  location.coordinates[1] <= 90;

const idOf = (value: string | { _id: string } | null | undefined) =>
  typeof value === "string" ? value : value?._id;

const invalidBranchSnapshot =
  "Branch GPS target snapshot is invalid. Review the Branch Job target before continuing.";
const branchUnavailable =
  "Branch location could not be verified. Verify the linked Branch in Branch Master.";
const branchUnconfigured =
  "Branch location is not configured. Configure valid GPS coordinates in Branch Master before continuing.";
const invalidBranchCoordinates =
  "Branch GPS coordinates are invalid. Verify Branch Master GPS before continuing.";

function isValidBranchSnapshot(job: EmployeeJobTargetInput) {
  const snapshot = job.branchSnapshot;
  const branchId = idOf(job.branchId);
  if (
    !snapshot ||
    !branchId ||
    !snapshot.branchId ||
    snapshot.branchId.toLowerCase() !== branchId.toLowerCase() ||
    (job.targetType && job.targetType !== "BRANCH") ||
    job.atmId ||
    ![
      snapshot.branchCode,
      snapshot.branchName,
      snapshot.address,
      snapshot.city,
      snapshot.bankName,
    ].every((value) => typeof value === "string" && value.trim().length > 0) ||
    !snapshot.bankId ||
    !Number.isFinite(new Date(snapshot.capturedAt).getTime()) ||
    Boolean(snapshot.regionId) !== Boolean(snapshot.districtId) ||
    typeof snapshot.locationConfigured !== "boolean"
  ) {
    return false;
  }

  if (snapshot.locationConfigured) {
    return isValidJobGpsPoint(snapshot.location);
  }
  return snapshot.location === undefined || snapshot.location === null;
}

export function getEmployeeJobGpsTarget(
  job: EmployeeJobTargetInput,
): EmployeeJobGpsTargetResolution {
  const branch =
    typeof job.branchId === "object" && job.branchId !== null
      ? job.branchId
      : null;
  const isBranchJob =
    job.targetType === "BRANCH" ||
    (job.targetType !== "ATM" && Boolean(job.branchId || job.branchSnapshot));

  if (isBranchJob) {
    if (!isValidBranchSnapshot(job) || !job.branchSnapshot) {
      return { error: invalidBranchSnapshot };
    }

    const snapshot = job.branchSnapshot;
    if (snapshot.locationConfigured) {
      const [longitude, latitude] = snapshot.location!.coordinates;
      return {
        target: {
          targetType: "BRANCH",
          targetName: "Branch",
          targetId: snapshot.branchId,
          latitude,
          longitude,
          locationSource: "BRANCH_SNAPSHOT",
        },
      };
    }

    if (!branch || branch._id.toLowerCase() !== snapshot.branchId.toLowerCase()) {
      return { error: branchUnavailable };
    }
    if (branch.locationConfigured !== true) {
      return {
        error: branchUnconfigured,
        locationUnconfigured: true,
        targetId: snapshot.branchId,
      };
    }
    if (!isValidJobGpsPoint(branch.location)) {
      return { error: invalidBranchCoordinates };
    }

    const [longitude, latitude] = branch.location.coordinates;
    return {
      target: {
        targetType: "BRANCH",
        targetName: "Branch",
        targetId: snapshot.branchId,
        latitude,
        longitude,
        locationSource: "BRANCH_CURRENT_FALLBACK",
      },
    };
  }

  const atm =
    typeof job.atmId === "object" && job.atmId !== null ? job.atmId : null;
  if (
    !atm ||
    atm.locationConfigured !== true ||
    !isValidJobGpsPoint(atm.location)
  ) {
    return {
      error:
        "ATM location is not configured. Contact an administrator before completing this job.",
    };
  }
  const [longitude, latitude] = atm.location.coordinates;

  return {
    target: {
      targetType: "ATM",
      targetName: "ATM",
      targetId: atm._id,
      latitude,
      longitude,
      locationSource: "ATM_CURRENT",
    },
  };
}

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

