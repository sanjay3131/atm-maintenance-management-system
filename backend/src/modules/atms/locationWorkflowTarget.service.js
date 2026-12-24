import ApiError from "../../utils/ApiError.js";
import ATM from "./atm.model.js";
import Branch from "../branches/branch.model.js";

export const getLocationTargetType = (value) =>
  value.targetType ?? (value.branchId ? "BRANCH" : "ATM");

export const getLocationTargetId = (value) =>
  getLocationTargetType(value) === "BRANCH" ? value.branchId : value.atmId;

export const getLocationTargetFields = (targetType, targetId) =>
  targetType === "BRANCH"
    ? { targetType, branchId: targetId }
    : { targetType: "ATM", atmId: targetId };

export const getLocationTargetFilter = (targetType, targetId) =>
  targetType === "BRANCH"
    ? { targetType: "BRANCH", branchId: targetId }
    : { atmId: targetId };

export const loadLocationTarget = async (
  targetType,
  targetId,
  { session, activeBranch = false } = {},
) => {
  const Model = targetType === "BRANCH" ? Branch : ATM;
  const filter =
    targetType === "BRANCH"
      ? {
          _id: targetId,
          isDeleted: false,
          ...(activeBranch ? { isActive: true } : {}),
        }
      : { _id: targetId, isDeleted: false };
  const query = Model.findOne(filter);
  if (session) query.session(session);
  const target = await query;
  if (!target) {
    throw new ApiError(
      404,
      targetType === "BRANCH" ? "Branch not found" : "ATM not found",
    );
  }
  return target;
};

export const bumpLocationTargetRevision = async (
  targetType,
  targetId,
  session,
) => {
  if (targetType === "BRANCH") {
    return Boolean(await Branch.bumpLocationWorkflowRevision(targetId, session));
  }
  return ATM.bumpLocationWorkflowRevision(targetId, session);
};

export const getOfficialLocationSnapshot = (targetType, target) => {
  const coordinates = target.location?.coordinates;
  return {
    locationConfigured: Boolean(target.locationConfigured),
    coordinates:
      Array.isArray(coordinates) &&
      coordinates.length === 2 &&
      coordinates.every(Number.isFinite)
        ? [...coordinates]
        : null,
    locationCapturedAt: target.locationCapturedAt ?? null,
    locationCapturedBy: target.locationCapturedBy ?? null,
    ...(targetType === "BRANCH"
      ? { locationWorkflowRevision: target.locationWorkflowRevision ?? 0 }
      : {}),
  };
};

export const assertTargetReferences = ({
  targetType,
  atmId,
  branchId,
}) => {
  const resolvedType = targetType ?? (branchId ? "BRANCH" : "ATM");
  const hasATM = Boolean(atmId);
  const hasBranch = Boolean(branchId);
  if (hasATM === hasBranch) {
    throw new ApiError(400, "Exactly one ATM or Branch target is required");
  }
  if (
    (resolvedType === "ATM" && !hasATM) ||
    (resolvedType === "BRANCH" && !hasBranch) ||
    !["ATM", "BRANCH"].includes(resolvedType)
  ) {
    throw new ApiError(400, "Location target does not match targetType");
  }
  return {
    targetType: resolvedType,
    targetId: resolvedType === "BRANCH" ? branchId : atmId,
  };
};
