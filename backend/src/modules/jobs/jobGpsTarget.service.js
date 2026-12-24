import ApiError from "../../utils/ApiError.js";
import ATM from "../atms/atm.model.js";
import Branch from "../branches/branch.model.js";

const inSession = (query, session) =>
  session && typeof query.session === "function"
    ? query.session(session)
    : query;

const referenceId = (value) => value?._id ?? value;
const sameId = (left, right) =>
  Boolean(left && right) &&
  String(referenceId(left)).toLowerCase() ===
    String(referenceId(right)).toLowerCase();

const isValidGeoJsonPoint = (point) =>
  point?.type === "Point" &&
  Array.isArray(point.coordinates) &&
  point.coordinates.length === 2 &&
  Number.isFinite(point.coordinates[0]) &&
  Number.isFinite(point.coordinates[1]) &&
  point.coordinates[0] >= -180 &&
  point.coordinates[0] <= 180 &&
  point.coordinates[1] >= -90 &&
  point.coordinates[1] <= 90;

export const getJobGpsTargetType = (job) =>
  job.getTargetType?.() ??
  job.targetType ??
  (job.branchId || job.branchSnapshot ? "BRANCH" : job.atmId ? "ATM" : null);

const getBranchSnapshotError = () =>
  new ApiError(
    409,
    "Branch GPS target snapshot is invalid. Review the Branch Job target before continuing.",
  );

const assertBranchSnapshot = (job) => {
  const snapshot = job.branchSnapshot;
  const jobBranchId = job.branchId;
  if (
    !snapshot ||
    !jobBranchId ||
    !snapshot.branchId ||
    !sameId(snapshot.branchId, jobBranchId) ||
    (job.targetType && job.targetType !== "BRANCH") ||
    job.atmId ||
    !["branchCode", "branchName", "address", "city", "bankName"].every(
      (field) =>
        typeof snapshot[field] === "string" &&
        snapshot[field].trim().length > 0,
    ) ||
    !snapshot.bankId ||
    !Number.isFinite(new Date(snapshot.capturedAt).getTime()) ||
    Boolean(snapshot.regionId) !== Boolean(snapshot.districtId) ||
    typeof snapshot.locationConfigured !== "boolean"
  ) {
    throw getBranchSnapshotError();
  }

  if (snapshot.locationConfigured) {
    if (!isValidGeoJsonPoint(snapshot.location)) {
      throw getBranchSnapshotError();
    }
  } else if (snapshot.location !== undefined && snapshot.location !== null) {
    throw getBranchSnapshotError();
  }

  return snapshot;
};

const getConfiguredLocationError = (targetType) =>
  new ApiError(
    400,
    targetType === "BRANCH"
      ? "Branch location is not configured. Configure valid GPS coordinates in Branch Master before continuing."
      : "ATM location is not configured. Please configure the ATM location before completing this job.",
  );
const invalidBranchCoordinatesError = () =>
  new ApiError(
    400,
    "Branch GPS coordinates are invalid. Verify Branch Master GPS before continuing.",
  );

const getBranch = async (branchId, session) => {
  const query = Branch.findById(branchId);
  return inSession(query, session);
};

const assertCurrentBranchLocation = async (branch, expectedBranchId) => {
  if (!branch || branch.isDeleted || !sameId(branch._id, expectedBranchId)) {
    throw new ApiError(
      404,
      "Branch location could not be verified. Verify the linked Branch in Branch Master.",
    );
  }
  if (
    branch.locationConfigured !== true
  ) {
    throw getConfiguredLocationError("BRANCH");
  }
  if (!isValidGeoJsonPoint(branch.location)) {
    throw invalidBranchCoordinatesError();
  }
  return branch;
};

export const resolveJobGpsTarget = async (
  job,
  { session, requireCurrentBranchLocation = false } = {},
) => {
  const targetType = getJobGpsTargetType(job);

  if (targetType === "ATM") {
    if (!job.atmId || job.branchId || job.branchSnapshot) {
      throw new ApiError(409, "ATM Job target is invalid.");
    }
    const atm = await inSession(ATM.findById(referenceId(job.atmId)), session);
    if (!atm || atm.isDeleted) throw new ApiError(404, "ATM not found");
    if (
      atm.locationConfigured !== true ||
      !isValidGeoJsonPoint(atm.location)
    ) {
      throw getConfiguredLocationError("ATM");
    }

    const [longitude, latitude] = atm.location.coordinates;
    return {
      targetType: "ATM",
      targetId: String(atm._id),
      targetLabel: atm.atmId || atm.locationName || "ATM",
      locationConfigured: true,
      latitude,
      longitude,
      locationSource: "ATM_CURRENT",
    };
  }

  if (targetType !== "BRANCH") {
    throw new ApiError(409, "Job GPS target is missing or invalid.");
  }

  const snapshot = assertBranchSnapshot(job);
  let currentBranch;
  if (snapshot.locationConfigured) {
    if (requireCurrentBranchLocation) {
      currentBranch = await assertCurrentBranchLocation(
        await getBranch(referenceId(job.branchId), session),
        snapshot.branchId,
      );
    }
    const [longitude, latitude] = snapshot.location.coordinates;
    return {
      targetType: "BRANCH",
      targetId: String(snapshot.branchId),
      targetLabel: snapshot.branchCode || snapshot.branchName,
      locationConfigured: true,
      latitude,
      longitude,
      locationSource: "BRANCH_SNAPSHOT",
    };
  }

  currentBranch = await assertCurrentBranchLocation(
    await getBranch(referenceId(job.branchId), session),
    snapshot.branchId,
  );
  const [longitude, latitude] = currentBranch.location.coordinates;
  return {
    targetType: "BRANCH",
    targetId: String(snapshot.branchId),
    targetLabel: snapshot.branchCode || snapshot.branchName,
    locationConfigured: true,
    latitude,
    longitude,
    locationSource: "BRANCH_CURRENT_FALLBACK",
  };
};
