import mongoose from "mongoose";
import ApiError from "../../utils/ApiError.js";
import AMC from "../amc/amc.model.js";
import ATM from "./atm.model.js";
import Branch from "../branches/branch.model.js";
import ATMLocationRequest from "./atmLocationRequest.model.js";
import Employee from "../employees/employee.model.js";
import ATMLocationTask from "./atmLocationTask.model.js";
import Job from "../jobs/jobs.model.js";
import { taskRequestSubmissionFilter } from "./atmLocationTask.service.js";
import { escapeRegex } from "../../utils/geographicQuery.js";
import {
  assertTargetReferences,
  bumpLocationTargetRevision,
  getLocationTargetFields,
  getLocationTargetFilter,
  getLocationTargetType,
  getOfficialLocationSnapshot,
  loadLocationTarget,
} from "./locationWorkflowTarget.service.js";
import { JOB_STATUS } from "../../utils/jobStatus.js";

const sameId = (left, right) =>
  String(left?._id ?? left) === String(right?._id ?? right);

const withTransaction = async (operation) => {
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      result = await operation(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
};

const sessionQuery = (query, session) =>
  typeof query?.session === "function" ? query.session(session) : query;

const requestView = (request) => ({
  _id: request._id,
  targetType: getLocationTargetType(request),
  atmId: request.atmId,
  branchId: request.branchId,
  requestType: request.requestType,
  requestedBy: request.requestedBy,
  requesterRole: request.requesterRole,
  requesterEmployeeId: request.requesterEmployeeId,
  amcId: request.amcId,
  locationTaskId: request.locationTaskId,
  jobId: request.jobId,
  proposedLatitude: request.proposedLatitude,
  proposedLongitude: request.proposedLongitude,
  accuracy: request.accuracy,
  inputSource: request.inputSource,
  submittedAt: request.submittedAt,
  officialLocationSnapshot: request.officialLocationSnapshot,
  status: request.status,
  reviewedBy: request.reviewedBy,
  reviewedAt: request.reviewedAt,
  rejectionReason: request.rejectionReason,
  createdAt: request.createdAt,
  updatedAt: request.updatedAt,
});

const locationTaskEventView = (task) => ({
  _id: task._id,
  targetType: task.targetType ?? "ATM",
  atmId: task.atmId,
  branchId: task.branchId,
  assignedEmployeeId: task.assignedEmployeeId,
  createdBy: task.createdBy,
  updatedBy: task.updatedBy,
  assignmentHistory: task.assignmentHistory,
});

const requestMutationResult = (request, linkedTask, includeLinkedTask) => {
  const requestResult = requestView(request);
  return includeLinkedTask
    ? { request: requestResult, linkedTask }
    : requestResult;
};

const isDuplicateKeyError = (error) => error?.code === 11000;

const assertReviewerIsNotRequester = (request, reviewerId) => {
  if (sameId(request.requestedBy, reviewerId)) {
    throw new ApiError(403, "You cannot review your own location request");
  }
};

const submitBranchLocationRequest = async ({
  branchId,
  jobId,
  locationTaskId,
  requester,
  latitude,
  longitude,
  accuracy,
  capturedAt,
  inputSource,
}) => {
  if (requester.userType !== "employee") {
    throw new ApiError(403, "Only an assigned employee can submit a Branch location");
  }
  const employee = await Employee.findOne({
    userId: requester._id,
    status: "active",
  });
  if (!employee) throw new ApiError(403, "Active employee record not found");

  const branch = await loadLocationTarget("BRANCH", branchId, {
    activeBranch: true,
  });
  let task;
  if (locationTaskId) {
    task = await ATMLocationTask.findOne({
      _id: locationTaskId,
      targetType: "BRANCH",
      branchId: branch._id,
      assignedEmployeeId: employee._id,
      active: true,
      status: "IN_PROGRESS",
      locationRequestId: null,
    });
    if (!task) {
      throw new ApiError(403, "Location Task is not active or is no longer assigned to you");
    }
    if (
      (task.taskType === "INITIAL_COLLECTION" && branch.locationConfigured) ||
      (task.taskType === "LOCATION_CORRECTION" && !branch.locationConfigured)
    ) {
      throw new ApiError(409, "Location Task no longer matches the Branch location state");
    }
  } else if (jobId) {
    const job = await Job.findOne({
      _id: jobId,
      targetType: "BRANCH",
      branchId: branch._id,
      assignedEmployeeId: requester._id,
      status: { $in: [JOB_STATUS.ACCEPTED, JOB_STATUS.IN_PROGRESS] },
      isDeleted: false,
    }).select("_id branchId branchSnapshot");
    if (
      !job ||
      !job.branchSnapshot ||
      String(job.branchSnapshot.branchId) !== String(branch._id)
    ) {
      throw new ApiError(403, "This active Branch Job is not assigned to you");
    }
    const captureTimestamp = new Date(capturedAt).getTime();
    const now = Date.now();
    if (
      !Number.isFinite(captureTimestamp) ||
      captureTimestamp > now + 30_000 ||
      now - captureTimestamp > 120_000
    ) {
      throw new ApiError(400, "GPS capture must be no more than 2 minutes old");
    }
    if (
      inputSource !== "GPS" ||
      !Number.isFinite(accuracy) ||
      accuracy < 0 ||
      accuracy > 50
    ) {
      throw new ApiError(400, "GPS submissions require accuracy of 50 meters or better");
    }
  } else {
    throw new ApiError(403, "Branch submissions must be linked to an assigned Job or Location Task");
  }

  try {
    return await withTransaction(async (session) => {
      const locked = await bumpLocationTargetRevision(
        "BRANCH",
        branch._id,
        session,
      );
      if (!locked) throw new ApiError(404, "Branch not found");
      const current = await loadLocationTarget("BRANCH", branch._id, { session });
      const activeTask = await sessionQuery(
        ATMLocationTask.findOne({
          targetType: "BRANCH",
          branchId: branch._id,
          active: true,
        }),
        session,
      );
      if (activeTask && String(activeTask._id) !== String(locationTaskId ?? "")) {
        throw new ApiError(
          409,
          String(activeTask.assignedEmployeeId) === String(employee._id)
            ? "Continue this proposal through your active Location Task"
            : "A Location Task is already active for this Branch",
        );
      }
      if (jobId) {
        const eligibleJob = await sessionQuery(
          Job.findOne({
            _id: jobId,
            targetType: "BRANCH",
            branchId: branch._id,
            assignedEmployeeId: requester._id,
            status: { $in: [JOB_STATUS.ACCEPTED, JOB_STATUS.IN_PROGRESS] },
            isDeleted: false,
          }).select("_id"),
          session,
        );
        if (!eligibleJob) {
          throw new ApiError(409, "Branch Job is no longer eligible for location submission");
        }
      }
      if (
        !locationTaskId &&
        current.locationConfigured === true &&
        current.locationRequestWindowOpen !== true
      ) {
        throw new ApiError(
          409,
          "Branch location requests are closed. Contact an Admin to reopen requests.",
        );
      }
      const snapshot = getOfficialLocationSnapshot("BRANCH", current);
      const [createdRequest] = await ATMLocationRequest.create(
        [
          {
            targetType: "BRANCH",
            branchId: current._id,
            locationTaskId: locationTaskId ?? null,
            jobId: jobId ?? null,
            requestType: snapshot.locationConfigured
              ? "LOCATION_CHANGE"
              : "INITIAL_CONFIGURATION",
            requestedBy: requester._id,
            requesterRole: requester.userType,
            requesterEmployeeId: employee._id,
            amcId: null,
            proposedLatitude: latitude,
            proposedLongitude: longitude,
            accuracy,
            inputSource,
            capturedAt: capturedAt ? new Date(capturedAt) : null,
            officialLocationSnapshot: snapshot,
            status: "PENDING",
          },
        ],
        { session },
      );
      if (locationTaskId) {
        const updatedTask = await ATMLocationTask.findOneAndUpdate(
          {
            _id: locationTaskId,
            targetType: "BRANCH",
            branchId: current._id,
            assignedEmployeeId: employee._id,
            active: true,
            status: "IN_PROGRESS",
            locationRequestId: null,
          },
          {
            $set: {
              status: "PENDING_REVIEW",
              locationRequestId: createdRequest._id,
              updatedBy: requester._id,
            },
          },
          { new: true, runValidators: true, session },
        );
        if (!updatedTask) {
          throw new ApiError(409, "Location Task changed while the proposal was being submitted");
        }
      }
      return createdRequest;
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new ApiError(409, "A pending location request already exists for this Branch");
    }
    throw error;
  }
};

export const submitATMlocationRequest = async ({
  targetType,
  atmId,
  branchId,
  jobId,
  requester,
  latitude,
  longitude,
  accuracy,
  capturedAt,
  inputSource,
  amcId,
  locationTaskId,
}) => {
  const resolvedTargetType = targetType ?? (branchId ? "BRANCH" : "ATM");
  assertTargetReferences({ targetType: resolvedTargetType, atmId, branchId });
  if (resolvedTargetType === "BRANCH") {
    if (atmId || amcId) {
      throw new ApiError(400, "Branch requests cannot include ATM or AMC references");
    }
    return submitBranchLocationRequest({
      branchId,
      jobId,
      locationTaskId,
      requester,
      latitude,
      longitude,
      accuracy,
      capturedAt,
      inputSource,
    });
  }
  if (branchId || jobId) {
    throw new ApiError(400, "ATM requests cannot include Branch Job references");
  }
  if (locationTaskId && requester.userType !== "employee") {
    throw new ApiError(403, "Only the assigned employee can submit for a location task");
  }
  const atm = await ATM.findOne({ _id: atmId, isDeleted: false });
  if (!atm) throw new ApiError(404, "ATM not found");

  let requesterEmployeeId = null;
  let linkedAmcId = null;
  let linkedAmc = null;
  if (amcId) {
    linkedAmc = await AMC.findOne({
      _id: amcId,
      atmId: atm._id,
      isDeleted: false,
      ...(requester.userType === "employee"
        ? {
            employeeId: requester._id,
            status: { $in: ["PENDING", "IN_PROGRESS", "OVERDUE"] },
          }
        : {}),
    });
    if (!linkedAmc) {
      throw new ApiError(403, "AMC is not associated with this ATM");
    }
    linkedAmcId = linkedAmc._id;
  }

  if (requester.userType === "employee") {
    const employee = await Employee.findOne({
      userId: requester._id,
      status: "active",
    });
    if (!employee) throw new ApiError(403, "Active employee record not found");

    let activeLocationTask = null;
    if (locationTaskId) {
      activeLocationTask = await ATMLocationTask.findOne({
        _id: locationTaskId,
        atmId: atm._id,
        assignedEmployeeId: employee._id,
        active: true,
        status: "IN_PROGRESS",
        locationRequestId: null,
      });
      if (!activeLocationTask) {
        throw new ApiError(
          403,
          "Location task is not active or is no longer assigned to you",
        );
      }
      if (
        (activeLocationTask.taskType === "INITIAL_COLLECTION" &&
          atm.locationConfigured === true) ||
        (activeLocationTask.taskType === "LOCATION_CORRECTION" &&
          atm.locationConfigured !== true)
      ) {
        throw new ApiError(
          409,
          "Location task type no longer matches the ATM's confirmed-location state",
        );
      }
    } else {
      const taskForATM = await ATMLocationTask.findOne({
        atmId: atm._id,
        active: true,
      });
      if (taskForATM) {
        throw new ApiError(
          409,
          "Submit this proposal through the currently assigned location task",
        );
      }
    }

    const isAssignedToATM = (atm.assignedEmployeeId ?? []).some((id) =>
      sameId(id, employee._id),
    );

    if (!activeLocationTask && !isAssignedToATM && !linkedAmcId) {
      throw new ApiError(403, "You are not assigned to this ATM");
    }
    requesterEmployeeId = employee._id;

    if (
      !activeLocationTask &&
      atm.locationConfigured === true &&
      atm.locationRequestWindowOpen !== true
    ) {
      throw new ApiError(
        409,
        "ATM location requests are closed. Contact an Admin to reopen requests for this ATM.",
      );
    }
  }

  const snapshot = getOfficialLocationSnapshot("ATM", atm);
  try {
    const requestData = {
      atmId: atm._id,
      locationTaskId: locationTaskId ?? null,
      requestType: snapshot.locationConfigured
        ? "LOCATION_CHANGE"
        : "INITIAL_CONFIGURATION",
      requestedBy: requester._id,
      requesterRole: requester.userType,
      requesterEmployeeId,
      amcId: linkedAmcId,
      proposedLatitude: latitude,
      proposedLongitude: longitude,
      accuracy: accuracy ?? null,
      inputSource,
      officialLocationSnapshot: snapshot,
      status: "PENDING",
    };
    let request;
    if (locationTaskId) {
      request = await withTransaction(async (session) => {
        const [createdRequest] = await ATMLocationRequest.create(
          [requestData],
          { session },
        );
        const updatedTask = await ATMLocationTask.findOneAndUpdate(
          {
            ...taskRequestSubmissionFilter({
              taskId: locationTaskId,
              atmId: atm._id,
              employeeId: requesterEmployeeId,
            }),
            locationRequestId: null,
          },
          {
            $set: {
              status: "PENDING_REVIEW",
              locationRequestId: createdRequest._id,
              updatedBy: requester._id,
            },
          },
          { new: true, runValidators: true, session },
        );
        if (!updatedTask) {
          throw new ApiError(
            409,
            "Location task changed while the proposal was being submitted",
          );
        }
        return createdRequest;
      });
    } else {
      request = await withTransaction(async (session) => {
        const locked = await ATM.bumpLocationWorkflowRevision(atm._id, session);
        if (!locked) throw new ApiError(404, "ATM not found");

        const activeLocationTask = await sessionQuery(
          ATMLocationTask.findOne({ atmId: atm._id, active: true }),
          session,
        );
        if (activeLocationTask) {
          throw new ApiError(
            409,
            "Submit this proposal through the currently assigned location task",
          );
        }

        const [createdRequest] = await ATMLocationRequest.create(
          [requestData],
          { session },
        );
        return createdRequest;
      });
    }
    return requestView(request);
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new ApiError(
        409,
        "A pending location request already exists for this ATM",
      );
    }
    throw error;
  }
};

export const listATMlocationRequests = async ({
  targetType,
  status,
  page,
  limit,
  atmId,
  branchId,
  jobId,
  bankId,
  search,
  districtId,
  regionId,
  employeeId,
  requesterId,
}) => {
  if (targetType === "BRANCH") {
    let matchingBranchIds;
    if (search || bankId || districtId || regionId) {
      const branchFilter = {
        isDeleted: false,
        ...(bankId ? { bankId } : {}),
        ...(districtId ? { districtId } : {}),
        ...(regionId ? { regionId } : {}),
        ...(search
          ? {
              $or: [
                { branchCode: { $regex: escapeRegex(search), $options: "i" } },
                { branchName: { $regex: escapeRegex(search), $options: "i" } },
                { address: { $regex: escapeRegex(search), $options: "i" } },
                { city: { $regex: escapeRegex(search), $options: "i" } },
              ],
            }
          : {}),
      };
      matchingBranchIds = await Branch.find(branchFilter).distinct("_id");
    }
    const filter = {
      targetType: "BRANCH",
      ...(status ? { status } : {}),
      ...(employeeId ? { requesterEmployeeId: employeeId } : {}),
      ...(requesterId ? { requestedBy: requesterId } : {}),
      ...(jobId ? { jobId } : {}),
      ...(branchId && matchingBranchIds
        ? { $and: [{ branchId }, { branchId: { $in: matchingBranchIds } }] }
        : branchId
          ? { branchId }
          : matchingBranchIds
            ? { branchId: { $in: matchingBranchIds } }
            : {}),
    };
    const skip = (page - 1) * limit;
    const [requests, total] = await Promise.all([
      ATMLocationRequest.find(filter)
        .sort({ submittedAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .populate(
          "branchId",
          "branchCode branchName address city locationConfigured location locationAccuracy locationCapturedAt locationRequestWindowOpen bankId regionId districtId geographyStatus",
        )
        .populate("branchId.bankId", "bankName bankCode")
        .populate("branchId.regionId", "name")
        .populate("branchId.districtId", "districtName")
        .populate("requestedBy", "firstName lastName userType")
        .populate("requesterEmployeeId", "employeeCode")
        .populate("reviewedBy", "firstName lastName userType")
        .populate("jobId", "jobId title status")
        .populate("locationTaskId", "status taskType"),
      ATMLocationRequest.countDocuments(filter),
    ]);
    return {
      requests: requests.map(requestView),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }
  let matchingATMIds;
  if (search || districtId || regionId) {
    const atmFilter = {
      isDeleted: false,
      ...(districtId ? { districtId } : {}),
      ...(regionId ? { regionId } : {}),
      ...(search
        ? {
            $or: [
              { clientAtmId: { $regex: escapeRegex(search), $options: "i" } },
              { atmId: { $regex: escapeRegex(search), $options: "i" } },
              { locationName: { $regex: escapeRegex(search), $options: "i" } },
              { address: { $regex: escapeRegex(search), $options: "i" } },
            ],
          }
        : {}),
    };
    matchingATMIds = await ATM.find(atmFilter).distinct("_id");
  }
  const filter = {
    ...(status ? { status } : {}),
    ...(employeeId ? { requesterEmployeeId: employeeId } : {}),
    ...(requesterId ? { requestedBy: requesterId } : {}),
    ...(atmId && matchingATMIds
      ? { $and: [{ atmId }, { atmId: { $in: matchingATMIds } }] }
      : atmId
        ? { atmId }
        : matchingATMIds
          ? { atmId: { $in: matchingATMIds } }
          : {}),
  };
  const skip = (page - 1) * limit;
  const [requests, total] = await Promise.all([
    ATMLocationRequest.find(filter)
      .sort({ submittedAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate(
        "atmId",
        "atmId clientAtmId locationName address locationConfigured locationRequestReopenedAt locationRequestWindowOpen districtId regionId",
      )
      .populate("atmId.districtId", "districtName")
      .populate("atmId.regionId", "name")
      .populate("requestedBy", "firstName lastName userType")
      .populate("requesterEmployeeId", "employeeCode")
      .populate("reviewedBy", "firstName lastName userType"),
    ATMLocationRequest.countDocuments(filter),
  ]);
  return {
    requests: requests.map(requestView),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
};

export const getATMlocationRequest = async (requestId) => {
  const request = await ATMLocationRequest.findById(requestId);
  if (!request) throw new ApiError(404, "Location request not found");
  await request.populate([
    {
      path: "atmId",
      select:
        "atmId clientAtmId locationName address locationConfigured locationRequestReopenedAt locationRequestWindowOpen bankId districtId regionId",
      populate: [
        { path: "bankId", select: "bankName" },
        { path: "districtId", select: "districtName" },
        { path: "regionId", select: "name" },
      ],
    },
    {
      path: "branchId",
      select:
        "branchCode branchName address city locationConfigured location locationAccuracy bankId regionId districtId geographyStatus",
      populate: [
        { path: "bankId", select: "bankName bankCode" },
        { path: "regionId", select: "name" },
        { path: "districtId", select: "districtName" },
      ],
    },
    { path: "requestedBy", select: "firstName lastName userType" },
    { path: "requesterEmployeeId", select: "employeeCode" },
    { path: "reviewedBy", select: "firstName lastName userType" },
    { path: "jobId", select: "jobId title status" },
    { path: "locationTaskId", select: "status taskType" },
  ]);
  return requestView(request);
};

const buildLocationSnapshotFilter = (snapshot) => {
  const filter = {
    isDeleted: false,
    locationConfigured: snapshot.locationConfigured
      ? true
      : { $ne: true },
  };
  filter["location.coordinates"] = snapshot.coordinates ?? null;
  filter.locationCapturedAt = snapshot.locationCapturedAt ?? null;
  filter.locationCapturedBy = snapshot.locationCapturedBy ?? null;
  return filter;
};

const hasNoCoordinates = (coordinates) =>
  coordinates == null ||
  (Array.isArray(coordinates) && coordinates.length === 0);

const isValidLocationCoordinates = (coordinates) =>
  Array.isArray(coordinates) &&
  coordinates.length === 2 &&
  Number.isFinite(coordinates[0]) &&
  coordinates[0] >= -180 &&
  coordinates[0] <= 180 &&
  Number.isFinite(coordinates[1]) &&
  coordinates[1] >= -90 &&
  coordinates[1] <= 90;

const sameCoordinates = (currentLocation, snapshotCoordinates, configured) => {
  const currentCoordinates = currentLocation?.coordinates;
  if (
    configured === false &&
    hasNoCoordinates(currentCoordinates) &&
    hasNoCoordinates(snapshotCoordinates)
  ) {
    return currentLocation == null || currentLocation.type === "Point";
  }
  return (
    currentLocation?.type === "Point" &&
    isValidLocationCoordinates(currentCoordinates) &&
    isValidLocationCoordinates(snapshotCoordinates) &&
    currentCoordinates[0] === snapshotCoordinates[0] &&
    currentCoordinates[1] === snapshotCoordinates[1]
  );
};

const approveBranchLocationRequest = async ({
  requestId,
  reviewerId,
}) =>
  withTransaction(async (session) => {
    const reviewedAt = new Date();
    let linkedTask = null;
    const request = await sessionQuery(
      ATMLocationRequest.findOne({
        _id: requestId,
        targetType: "BRANCH",
        status: "PENDING",
      }),
      session,
    );
    if (!request) throw new ApiError(409, "Location request is no longer pending");
    assertReviewerIsNotRequester(request, reviewerId);

    const locked = await bumpLocationTargetRevision(
      "BRANCH",
      request.branchId,
      session,
    );
    if (!locked) throw new ApiError(409, "Branch is no longer available for location review");
    const branch = await loadLocationTarget("BRANCH", request.branchId, { session });
    const snapshot = request.officialLocationSnapshot;
    const expectedRevision = Number(snapshot.locationWorkflowRevision ?? 0) + 1;
    if (
      branch.locationWorkflowRevision !== expectedRevision ||
      Boolean(branch.locationConfigured) !== snapshot.locationConfigured ||
      !sameCoordinates(
        branch.location,
        snapshot.coordinates,
        snapshot.locationConfigured,
      ) ||
      (branch.locationCapturedAt?.getTime() ?? null) !==
        (snapshot.locationCapturedAt
          ? new Date(snapshot.locationCapturedAt).getTime()
          : null) ||
      String(branch.locationCapturedBy ?? "") !==
        String(snapshot.locationCapturedBy ?? "")
    ) {
      throw new ApiError(
        409,
        "Branch location changed after this request was submitted. Refresh the request and verify the current Branch location before approving.",
      );
    }

    const updatedRequest = await ATMLocationRequest.findOneAndUpdate(
      { _id: requestId, targetType: "BRANCH", status: "PENDING" },
      {
        $set: {
          status: "APPROVED",
          reviewedBy: reviewerId,
          reviewedAt,
          rejectionReason: null,
        },
      },
      { new: true, runValidators: true, session },
    );
    if (!updatedRequest) {
      throw new ApiError(409, "Location request is no longer pending");
    }
    const branchSnapshotFilter = {
      _id: request.branchId,
      isDeleted: false,
      locationWorkflowRevision: expectedRevision,
      locationConfigured:
        snapshot.locationConfigured === true
          ? true
          : { $in: [false, null] },
      locationCapturedAt: snapshot.locationCapturedAt ?? null,
      locationCapturedBy: snapshot.locationCapturedBy ?? null,
      "location.type":
        snapshot.locationConfigured === false &&
        hasNoCoordinates(snapshot.coordinates)
          ? { $in: [null, "Point"] }
          : "Point",
      "location.coordinates":
        snapshot.locationConfigured === false &&
        hasNoCoordinates(snapshot.coordinates)
          ? { $in: [null, []] }
          : snapshot.coordinates,
    };
    const updatedBranch = await Branch.findOneAndUpdate(
      branchSnapshotFilter,
      {
        $set: {
          location: {
            type: "Point",
            coordinates: [
              request.proposedLongitude,
              request.proposedLatitude,
            ],
          },
          locationConfigured: true,
          locationCapturedAt: reviewedAt,
          locationCapturedBy: reviewerId,
          locationAccuracy: request.accuracy,
          locationRequestWindowOpen: false,
          locationRequestApproved: true,
          updatedBy: reviewerId,
        },
        $inc: { locationWorkflowRevision: 1 },
      },
      { new: true, runValidators: true, session },
    );
    if (!updatedBranch) {
      throw new ApiError(
        409,
        "Branch location changed during approval. Refresh the request and verify the latest location before retrying.",
      );
    }

    if (request.locationTaskId) {
      const task = await ATMLocationTask.findOneAndUpdate(
        {
          _id: request.locationTaskId,
          targetType: "BRANCH",
          branchId: request.branchId,
          locationRequestId: request._id,
          active: true,
          status: "PENDING_REVIEW",
        },
        {
          $set: {
            status: "COMPLETED",
            active: false,
            completedAt: reviewedAt,
            completedBy: reviewerId,
            updatedBy: reviewerId,
          },
        },
        { new: true, runValidators: true, session },
      );
      if (!task) {
        throw new ApiError(409, "Location task changed before this proposal could be approved");
      }
      linkedTask = locationTaskEventView(task);
    }
    return requestMutationResult(updatedRequest, linkedTask, true);
  });

export const approveATMlocationRequest = async ({
  requestId,
  reviewerId,
  includeLinkedTask = false,
}) => {
  const branchRequest = await ATMLocationRequest.findOne({
    _id: requestId,
    targetType: "BRANCH",
  });
  if (branchRequest) {
    const result = await approveBranchLocationRequest({ requestId, reviewerId });
    return includeLinkedTask ? result : result.request;
  }
  const result = await withTransaction(async (session) => {
    const reviewedAt = new Date();
    let linkedTask = null;
    const pendingRequest = await sessionQuery(
      ATMLocationRequest.findOne({ _id: requestId, status: "PENDING" }),
      session,
    );
    if (!pendingRequest) {
      throw new ApiError(409, "Location request is no longer pending");
    }
    assertReviewerIsNotRequester(pendingRequest, reviewerId);
    if (!pendingRequest.locationTaskId) {
      const locked = await ATM.bumpLocationWorkflowRevision(
        pendingRequest.atmId,
        session,
      );
      if (!locked) {
        throw new ApiError(409, "ATM is no longer available for location review");
      }
      const activeLocationTask = await sessionQuery(
        ATMLocationTask.findOne({
          atmId: pendingRequest.atmId,
          active: true,
        }),
        session,
      );
      if (activeLocationTask) {
        throw new ApiError(
          409,
          "A location task is active for this ATM; resolve it before approving this request",
        );
      }
    }
    const request = await ATMLocationRequest.findOneAndUpdate(
      { _id: requestId, status: "PENDING" },
      {
        $set: {
          status: "APPROVED",
          reviewedBy: reviewerId,
          reviewedAt,
          rejectionReason: null,
        },
      },
      { new: true, runValidators: true, session },
    );
    if (!request) {
      throw new ApiError(409, "Location request is no longer pending");
    }

    const atm = await ATM.findOneAndUpdate(
      {
        _id: request.atmId,
        ...buildLocationSnapshotFilter(request.officialLocationSnapshot),
      },
      {
        $set: {
          location: {
            type: "Point",
            coordinates: [
              request.proposedLongitude,
              request.proposedLatitude,
            ],
          },
          locationConfigured: true,
          locationCapturedAt: reviewedAt,
          locationCapturedBy: reviewerId,
          locationAccuracy: request.accuracy,
          locationRequestWindowOpen: false,
          locationRequestApproved: true,
          updatedBy: reviewerId,
        },
      },
      { new: true, runValidators: true, session },
    );
    if (!atm) {
      throw new ApiError(
        409,
        "ATM location changed after this request was submitted",
      );
    }

    if (request.locationTaskId) {
      const task = await ATMLocationTask.findOneAndUpdate(
        {
          _id: request.locationTaskId,
          atmId: request.atmId,
          locationRequestId: request._id,
          active: true,
          status: "PENDING_REVIEW",
        },
        {
          $set: {
            status: "COMPLETED",
            active: false,
            completedAt: reviewedAt,
            completedBy: reviewerId,
            updatedBy: reviewerId,
          },
        },
        { new: true, runValidators: true, session },
      );
      if (!task) {
        throw new ApiError(
          409,
          "Location task changed before this proposal could be approved",
        );
      }
      linkedTask = locationTaskEventView(task);
    }

    return requestMutationResult(request, linkedTask, true);
  });
  return includeLinkedTask ? result : result.request;
};

export const rejectATMlocationRequest = async ({
  requestId,
  reviewerId,
  reason,
  includeLinkedTask = false,
}) => {
  const branchRequest = await ATMLocationRequest.findOne({
    _id: requestId,
    targetType: "BRANCH",
  });
  if (branchRequest) {
    const result = await withTransaction(async (session) => {
      const reviewedAt = new Date();
      const existing = await sessionQuery(
        ATMLocationRequest.findOne({
          _id: requestId,
          targetType: "BRANCH",
          status: "PENDING",
        }),
        session,
      );
      if (!existing) {
        throw new ApiError(409, "Location request is no longer pending");
      }
      assertReviewerIsNotRequester(existing, reviewerId);
      const request = await ATMLocationRequest.findOneAndUpdate(
        { _id: requestId, targetType: "BRANCH", status: "PENDING" },
        {
          $set: {
            status: "REJECTED",
            reviewedBy: reviewerId,
            reviewedAt,
            rejectionReason: reason.trim(),
          },
        },
        { new: true, runValidators: true, session },
      );
      if (!request) {
        throw new ApiError(409, "Location request is no longer pending");
      }
      let linkedTask = null;
      if (request.locationTaskId) {
        const task = await ATMLocationTask.findOneAndUpdate(
          {
            _id: request.locationTaskId,
            targetType: "BRANCH",
            branchId: request.branchId,
            locationRequestId: request._id,
            active: true,
            status: "PENDING_REVIEW",
          },
          { $set: { status: "REJECTED", updatedBy: reviewerId } },
          { new: true, runValidators: true, session },
        );
        if (!task) {
          throw new ApiError(409, "Location task changed before this proposal could be rejected");
        }
        linkedTask = locationTaskEventView(task);
      }
      return requestMutationResult(request, linkedTask, true);
    });
    return includeLinkedTask ? result : result.request;
  }

  const existing = await ATMLocationRequest.findOne({
    _id: requestId,
    status: "PENDING",
  });
  if (!existing) {
    throw new ApiError(409, "Location request is no longer pending");
  }
  assertReviewerIsNotRequester(existing, reviewerId);
  if (existing.locationTaskId) {
    const result = await withTransaction(async (session) => {
      const reviewedAt = new Date();
      const request = await ATMLocationRequest.findOneAndUpdate(
        { _id: requestId, status: "PENDING" },
        {
          $set: {
            status: "REJECTED",
            reviewedBy: reviewerId,
            reviewedAt,
            rejectionReason: reason.trim(),
          },
        },
        { new: true, runValidators: true, session },
      );
      if (!request) {
        throw new ApiError(409, "Location request is no longer pending");
      }
      const task = await ATMLocationTask.findOneAndUpdate(
        {
          _id: request.locationTaskId,
          atmId: request.atmId,
          locationRequestId: request._id,
          active: true,
          status: "PENDING_REVIEW",
        },
        { $set: { status: "REJECTED", updatedBy: reviewerId } },
        { new: true, runValidators: true, session },
      );
      if (!task) {
        throw new ApiError(
          409,
          "Location task changed before this proposal could be rejected",
        );
      }
      return requestMutationResult(
        request,
        locationTaskEventView(task),
        true,
      );
    });
    return includeLinkedTask ? result : result.request;
  }
  const request = await ATMLocationRequest.findOneAndUpdate(
    { _id: requestId, status: "PENDING" },
    {
      $set: {
        status: "REJECTED",
        reviewedBy: reviewerId,
        reviewedAt: new Date(),
        rejectionReason: reason.trim(),
      },
    },
    { new: true, runValidators: true },
  );
  if (!request) {
    throw new ApiError(409, "Location request is no longer pending");
  }
  return requestMutationResult(request, null, includeLinkedTask);
};

export const reopenATMlocationRequests = async ({
  targetType = "ATM",
  atmId,
  branchId,
  reviewerId,
}) => {
  if (targetType === "BRANCH") {
    const hasApprovedRequest = await ATMLocationRequest.exists({
      targetType: "BRANCH",
      branchId,
      status: "APPROVED",
    });
    if (!hasApprovedRequest) {
      throw new ApiError(409, "Branch has no approved location request to reopen");
    }
    const reopenedAt = new Date();
    const branch = await Branch.findOneAndUpdate(
      {
        _id: branchId,
        isDeleted: false,
        locationConfigured: true,
        locationRequestWindowOpen: { $ne: true },
      },
      {
        $set: {
          locationRequestReopenedAt: reopenedAt,
          locationRequestReopenedBy: reviewerId,
          locationRequestWindowOpen: true,
          updatedBy: reviewerId,
        },
        $push: {
          locationRequestReopenHistory: {
            openedAt: reopenedAt,
            openedBy: reviewerId,
          },
        },
        $inc: { locationWorkflowRevision: 1 },
      },
      { new: true, runValidators: true },
    );
    if (!branch) {
      throw new ApiError(
        409,
        "Branch is not eligible for reopening or requests are already open",
      );
    }
    return {
      targetType: "BRANCH",
      branchId: branch._id,
      locationRequestReopenedAt: branch.locationRequestReopenedAt,
      locationRequestReopenedBy: branch.locationRequestReopenedBy,
      locationRequestWindowOpen: branch.locationRequestWindowOpen,
    };
  }

  const hasApprovedRequest = await ATMLocationRequest.exists({
    atmId,
    status: "APPROVED",
  });
  if (!hasApprovedRequest) {
    throw new ApiError(
      409,
      "ATM has no approved location request to reopen",
    );
  }

  const reopenedAt = new Date();
  const atm = await ATM.findOneAndUpdate(
    {
      _id: atmId,
      isDeleted: false,
      locationConfigured: true,
      locationRequestWindowOpen: { $ne: true },
    },
    {
      $set: {
        locationRequestReopenedAt: reopenedAt,
        locationRequestReopenedBy: reviewerId,
        locationRequestWindowOpen: true,
        updatedBy: reviewerId,
      },
      $push: {
        locationRequestReopenHistory: {
          openedAt: reopenedAt,
          openedBy: reviewerId,
        },
      },
    },
    { new: true, runValidators: true },
  );
  if (!atm) {
    throw new ApiError(
      409,
      "ATM is not eligible for reopening or requests are already open",
    );
  }
  return {
    atmId: atm._id,
    locationRequestReopenedAt: atm.locationRequestReopenedAt,
    locationRequestReopenedBy: atm.locationRequestReopenedBy,
    locationRequestWindowOpen: atm.locationRequestWindowOpen,
  };
};
