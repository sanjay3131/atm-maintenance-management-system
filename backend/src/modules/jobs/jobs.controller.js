import mongoose from "mongoose";
import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";
import ApiError from "../../utils/ApiError.js";
import {
  CUSTOMER_VISIBLE_JOB_STATUSES,
  getActiveCustomerForUser,
  isCustomerVisibleJob,
  sameCustomerId,
  toCustomerSafeHistory,
  toCustomerSafeJob,
} from "../customers/customerAccess.js";
import Employee from "../employees/employee.model.js";
import Job from "./jobs.model.js";
import { LEGACY_JOB_WORK_TYPES } from "./jobWorkTypes.js";
import JobHistory from "./jobHistory.model.js";
import JobPhoto from "../jobPhotos/jobPhotos.model.js";
import ATM from "../atms/atm.model.js";
import Branch from "../branches/branch.model.js";
import RecurringMaintenancePlan from "./recurringMaintenancePlan.model.js";
import User from "../users/user.model.js";
import Bank from "../banks/bank.model.js";
import Region from "../region/region.model.js";
import District from "../districts/district.models.js";
import { validateGpsProximity } from "../../utils/haversine.js";
import { JOB_STATUS, VALID_STATUS_TRANSITIONS } from "../../utils/jobStatus.js";
import { deleteJobPhotos } from "../../config/cloudinaryCleanup.js";
import { escapeRegex } from "../../utils/geographicQuery.js";
import { findActiveEmployeeByUserId } from "../employees/employeeAssignment.service.js";
import {
  closeJobAndComplaint,
  cancelJobAndPreserveComplaintHistory,
  createJobWithComplaint,
  softDeleteJobAndUnlinkComplaint,
} from "../complaints/complaintJobIntegrity.service.js";
import {
  getGpsCaptureTimestampError,
  myJobPerformanceQuerySchema,
} from "./jobs.validation.js";
import {
  getJobGpsTargetType,
  resolveJobGpsTarget,
} from "./jobGpsTarget.service.js";
import { getJobPerformanceForUser } from "./jobPerformance.service.js";
import { captureATMGeographySnapshot } from "../../utils/geographySnapshot.js";
import {
  withDistrictGeographyFence,
  withGeographyFence,
} from "../districts/districtGeography.service.js";
import {
  publishDomainEventSafely,
} from "../../realtime/domain-events.js";
import {
  resolveActiveNotificationAdminRecipients,
  resolveAssignedJobEmployeeNotificationRecipients,
  resolveJobRecipients,
} from "../../realtime/recipient-resolver.js";
import { createWorkflowNotificationsSafely } from "../notification/notification.service.js";
import {
  createAdminCleaningRecord,
  createOrUpdateEmployeeCleaningRecord,
  isRecurringCleaningJob,
} from "../cleaningRecords/cleaningRecord.service.js";

// ============================================
// HELPERS
// ============================================
const REQUIRED_PHOTOS_PER_TYPE = 3;
const ADMIN_COMPLETION_ELIGIBLE_STATUSES = new Set([
  JOB_STATUS.PENDING,
  JOB_STATUS.ASSIGNED,
  JOB_STATUS.ACCEPTED,
  JOB_STATUS.IN_PROGRESS,
  JOB_STATUS.ON_HOLD,
  JOB_STATUS.REJECTED,
]);

const jobAdminNotificationText = {
  completed: ["Job completed", "An employee completed a job."],
  adminCompletedWithoutPhotos: [
    "Cleaning completed without photos",
    "An admin recorded a recurring cleaning completion without photo evidence.",
  ],
};

const publishJobUpdated = ({ job, action, previousEmployeeId } = {}) =>
  publishDomainEventSafely({
    event: "domain:job:updated",
    entityType: "job",
    entityId: job._id,
    action,
    resolveRecipients: () =>
      resolveJobRecipients(job, { previousEmployeeId }),
  });

const notifyJobAdmins = ({ job, action, actorId, dedupeKey }) => {
  const [title, message] = jobAdminNotificationText[action];
  return createWorkflowNotificationsSafely({
    resolveRecipients: () => resolveActiveNotificationAdminRecipients(actorId),
    context: `job ${job._id} ${action}`,
    title,
    message,
    data: { entityType: "job", jobId: String(job._id), action },
    dedupeKey:
      dedupeKey ?? `job:${job._id}:${action}:${job.updatedAt?.getTime?.() ?? ""}`,
  });
};

const notifyAssignedJobEmployee = (job, action) =>
  createWorkflowNotificationsSafely({
    resolveRecipients: () =>
      resolveAssignedJobEmployeeNotificationRecipients(job),
    context: `job ${job._id} ${action}`,
    title: action === "reassigned" ? "Job reassigned to you" : "Job assigned to you",
    message:
      action === "reassigned"
        ? "A job has been reassigned to you."
        : "A job has been assigned to you.",
    data: { entityType: "job", jobId: String(job._id), action },
    dedupeKey: `job:${job._id}:${action}:${job.assignedAt?.getTime?.() ?? ""}`,
  });

const inSession = (query, session) =>
  session ? query.session(session) : query;

const getGpsTargetHistoryDetails = (target) => {
  const coordinates = {
    latitude: target.latitude,
    longitude: target.longitude,
  };
  return {
    targetType: target.targetType,
    targetId: target.targetId,
    targetLabel: target.targetLabel,
    locationSource: target.locationSource,
    targetLocation: coordinates,
    ...(target.targetType === "BRANCH"
      ? { branchLocation: coordinates }
      : { atmLocation: coordinates }),
  };
};

const withMongoTransaction = async (operation) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await operation(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
};

const assertCleaningEvidence = async (job, session) => {
  const beforePhotoCountQuery = JobPhoto.countDocuments({
    _id: { $in: job.beforePhotos || [] },
    jobId: job._id,
    photoType: "before",
    isExpired: false,
    url: { $type: "string", $ne: "" },
  });
  const afterPhotoCountQuery = JobPhoto.countDocuments({
    _id: { $in: job.afterPhotos || [] },
    jobId: job._id,
    photoType: "after",
    isExpired: false,
    url: { $type: "string", $ne: "" },
  });
  const [beforeCount, afterCount] = await Promise.all([
    inSession(beforePhotoCountQuery, session),
    inSession(afterPhotoCountQuery, session),
  ]);

  const missingEvidence = [];
  if (beforeCount < REQUIRED_PHOTOS_PER_TYPE) {
    missingEvidence.push(
      `At least ${REQUIRED_PHOTOS_PER_TYPE} before photos are required`,
    );
  }
  if (afterCount < REQUIRED_PHOTOS_PER_TYPE) {
    missingEvidence.push(
      `At least ${REQUIRED_PHOTOS_PER_TYPE} after photos are required`,
    );
  }
  if (missingEvidence.length > 0) {
    throw new ApiError(400, missingEvidence.join(". "));
  }
};

const getPreviousAttemptDetails = (job) => ({
  completedAt: job.completedAt,
  completionMethod: job.completionMethod,
  completionNotes: job.completionNotes,
  completionRecordedBy: job.completionRecordedBy,
  verifiedAt: job.verifiedAt,
  approvedAt: job.approvedAt,
  employeeGpsAtCompletion: job.employeeGpsAtCompletion,
  gpsDistance: job.gpsDistance,
  gpsValidated: job.gpsValidated,
  employeeRemarks: job.employeeRemarks,
  adminRemarks: job.adminRemarks,
  beforePhotoIds: (job.beforePhotos || []).map(String),
  afterPhotoIds: (job.afterPhotos || []).map(String),
});

const clearCurrentAttempt = (job) => {
  job.acceptedAt = undefined;
  job.startedAt = undefined;
  job.completedAt = undefined;
  job.completionMethod = undefined;
  job.completionNotes = undefined;
  job.completionRecordedBy = undefined;
  job.verifiedAt = undefined;
  job.approvedAt = undefined;
  job.employeeGpsAtCompletion = undefined;
  job.gpsDistance = undefined;
  job.gpsValidated = false;
  job.employeeRemarks = "";
  job.adminRemarks = "";
  job.beforePhotos = [];
  job.afterPhotos = [];
};

const findEmployeeEligibleForJob = async (job, employeeUserId) => {
  const employee = await findActiveEmployeeByUserId(employeeUserId);

  if (isRecurringCleaningJob(job)) {
    const planId = job.recurringMaintenance?.planId;
    if (!planId) {
      throw new ApiError(
        409,
        "Recurring cleaning responsibility is missing",
      );
    }
    const plan = await RecurringMaintenancePlan.findById(planId).select(
      "assignedEmployeeId",
    );
    if (!plan) {
      throw new ApiError(404, "Recurring maintenance plan not found");
    }
    if (!plan.assignedEmployeeId) {
      throw new ApiError(
        409,
        "Recurring cleaning Job has no responsible employee",
      );
    }
    const responsibleEmployeeId = String(
      plan.assignedEmployeeId?._id ?? plan.assignedEmployeeId,
    ).toLowerCase();
    const selectedEmployeeId = String(employee._id).toLowerCase();
    if (responsibleEmployeeId !== selectedEmployeeId) {
      throw new ApiError(
        400,
        "Recurring cleaning Job must remain assigned to its responsible employee",
      );
    }
  }

  return employee;
};

const assertEmployeeWorkEligible = (employeeUserId) =>
  findActiveEmployeeByUserId(employeeUserId);

const validateEmployeeJobCompletion = async ({
  job,
  userId,
  gps,
  session,
}) => {
  if (!job || job.isDeleted) throw new ApiError(404, "Job not found");
  if (job.assignedEmployeeId?.toString() !== userId.toString()) {
    throw new ApiError(403, "This job is not assigned to you");
  }
  if (job.status !== JOB_STATUS.IN_PROGRESS) {
    throw new ApiError(400, `Cannot complete job with status: ${job.status}`);
  }

  const employee = await assertEmployeeWorkEligible(userId);
  await assertCleaningEvidence(job, session);

  const target = await resolveJobGpsTarget(job, { session });

  const { latitude, longitude, accuracy } = gps;
  const { isValid, distance } = validateGpsProximity(
    latitude,
    longitude,
    target.latitude,
    target.longitude,
    20,
  );
  if (!isValid) {
    throw new ApiError(
      403,
      `You are ${distance} meters away from the ${target.targetType === "BRANCH" ? "Branch" : "ATM"}. Must be within 20 meters.`,
    );
  }

  return { employee, target, distance, accuracy };
};

const rejectSubmissionForRework = async ({ job, req, remarks }) => {
  const rejectedFromStatus = job.status;
  const rejectionReason = remarks || "Rejected by admin";
  const rejectedAt = new Date();
  const previousAttempt = getPreviousAttemptDetails(job);

  let assignedEmployeeEligible = false;
  if (job.assignedEmployeeId) {
    try {
      await findActiveEmployeeByUserId(job.assignedEmployeeId);
      assignedEmployeeEligible = true;
    } catch (error) {
      if (![400, 404].includes(error.statusCode)) throw error;
    }
  }

  job.status = JOB_STATUS.REJECTED;
  job.rejectedAt = rejectedAt;
  job.rejectionReason = rejectionReason;
  clearCurrentAttempt(job);

  await logJobHistory({
    jobId: job._id,
    action: "rejected",
    fromStatus: rejectedFromStatus,
    toStatus: JOB_STATUS.REJECTED,
    performedBy: req.user._id,
    details: { rejectionReason, previousAttempt },
    req,
  });

  if (assignedEmployeeEligible) {
    job.status = JOB_STATUS.ASSIGNED;
    const assignedAt = new Date();
    job.assignedAt = assignedAt;
    job.assignedBy = req.user._id;
    await logJobHistory({
      jobId: job._id,
      action: "status_changed",
      fromStatus: JOB_STATUS.REJECTED,
      toStatus: JOB_STATUS.ASSIGNED,
      performedBy: req.user._id,
      details: {
        reason: "Returned to the assigned employee for rework",
        rejectionReason,
        assignedTo: job.assignedEmployeeId,
        assignedAt,
      },
      req,
    });
  }

  job.updatedBy = req.user._id;
  await job.save();
  return assignedEmployeeEligible;
};

const generateJobId = async () => {
  const date = new Date();
  const dateStr = date.toISOString().slice(0, 10).replace(/-/g, "");
  const count = await Job.countDocuments({
    createdAt: {
      $gte: new Date(date.setHours(0, 0, 0, 0)),
      $lt: new Date(date.setHours(23, 59, 59, 999)),
    },
  });
  return `JOB-${dateStr}-${String(count + 1).padStart(3, "0")}`;
};

const logJobHistory = async ({
  jobId,
  action,
  fromStatus,
  toStatus,
  performedBy,
  details = {},
  req,
  session,
  performedAt = new Date(),
}) => {
  const historyEntry = {
    jobId,
    action,
    fromStatus,
    toStatus,
    performedBy,
    performedAt,
    details,
    ipAddress: req?.ip || req?.headers["x-forwarded-for"] || null,
  };
  if (session) {
    await JobHistory.create([historyEntry], { session });
    return;
  }
  await JobHistory.create(historyEntry);
};

const addEmployeeCodes = async (job) => {
  const jobData = job.toObject();
  const history = Array.isArray(jobData.reassignmentHistory)
    ? jobData.reassignmentHistory
    : [];
  jobData.reassignmentHistory = history;
  jobData.beforePhotos = Array.isArray(jobData.beforePhotos)
    ? jobData.beforePhotos
    : [];
  jobData.afterPhotos = Array.isArray(jobData.afterPhotos)
    ? jobData.afterPhotos
    : [];
  const employeeUsers = [
    jobData.assignedEmployeeId,
    ...history.flatMap((item) => [item.fromEmployee, item.toEmployee]),
  ].filter(
    (user) =>
      user &&
      typeof user === "object" &&
      user._id &&
      (user.firstName || user.lastName),
  );
  const userIds = [
    ...new Set(employeeUsers.map((user) => user._id.toString())),
  ];

  if (userIds.length === 0) return jobData;

  const employeeRecords = await Employee.find({
    userId: { $in: userIds },
  })
    .select("userId employeeCode")
    .lean();
  const employeeCodes = new Map(
    employeeRecords.map((employee) => [
      employee.userId.toString(),
      employee.employeeCode,
    ]),
  );
  const attachCode = (user) => {
    if (!user || typeof user !== "object" || !user._id) return user;

    return {
      ...user,
      employeeCode: employeeCodes.get(user._id.toString()) ?? null,
    };
  };

  jobData.assignedEmployeeId = attachCode(jobData.assignedEmployeeId);
  jobData.reassignmentHistory = history.map((item) => ({
    ...item,
    fromEmployee: attachCode(item.fromEmployee),
    toEmployee: attachCode(item.toEmployee),
  }));

  return jobData;
};

const withEffectiveTargetType = (job) => {
  if (!job) return job;
  if (typeof job.toObject === "function") {
    const serialized = job.toObject();
    serialized.targetType = job.getTargetType?.() ?? job.targetType;
    return serialized;
  }
  return {
    ...job,
    targetType: job.targetType ?? (job.atmId ? "ATM" : undefined),
  };
};

export const captureBranchTargetSnapshot = async (branchId, session) => {
  const branchQuery = Branch.findById(branchId)
    .populate("bankId", "bankName bankCode isActive")
    .populate("regionId", "name isActive geographyStatus bankId")
    .populate("districtId", "districtName isActive geographyStatus bankId regionId");
  if (session) branchQuery.session(session);
  const branch = await branchQuery;

  if (!branch || branch.isDeleted) {
    throw new ApiError(404, "Branch not found");
  }
  if (!branch.isActive) {
    throw new ApiError(400, "Branch is inactive");
  }
  if (
    !branch.branchCode ||
    !branch.branchName ||
    !branch.address ||
    !branch.city
  ) {
    throw new ApiError(400, "Branch required details are incomplete");
  }
  const locationConfigured = Boolean(branch.locationConfigured);
  const location = branch.location;
  const coordinates = location?.coordinates;
  const hasLocationData =
    location?.type !== undefined ||
    (Array.isArray(coordinates) && coordinates.length > 0);
  if (
    (locationConfigured || hasLocationData) &&
    (location?.type !== "Point" ||
      !Array.isArray(coordinates) ||
      coordinates.length !== 2 ||
      !Number.isFinite(coordinates[0]) ||
      !Number.isFinite(coordinates[1]) ||
      coordinates[0] < -180 ||
      coordinates[0] > 180 ||
      coordinates[1] < -90 ||
      coordinates[1] > 90)
  ) {
    throw new ApiError(400, "Branch GPS coordinates are invalid");
  }

  const bank = branch.bankId;
  const bankId = bank?._id ?? bank;
  if (!bankId || !bank?.bankName) {
    throw new ApiError(400, "Branch Bank details are incomplete");
  }
  if (bank.isActive === false) {
    throw new ApiError(400, "Branch Bank is inactive");
  }

  let regionId;
  let regionName;
  let districtId;
  let districtName;
  if (branch.geographyStatus === "MAPPED") {
    const region = branch.regionId;
    const district = branch.districtId;
    regionId = region?._id ?? region;
    districtId = district?._id ?? district;
    if (
      !regionId ||
      !districtId ||
      !region?.name ||
      !district?.districtName
    ) {
      throw new ApiError(400, "Branch geography details are incomplete");
    }
    if (region.isActive === false || district.isActive === false) {
      throw new ApiError(400, "Branch geography is inactive");
    }
    if (region.geographyStatus !== "MAPPED" || district.geographyStatus !== "MAPPED") {
      throw new ApiError(400, "Branch geography is not mapped");
    }
    if (String(region.bankId ?? bankId) !== String(bankId)) {
      throw new ApiError(400, "Branch Region does not belong to the Branch Bank");
    }
    if (String(district.bankId ?? bankId) !== String(bankId)) {
      throw new ApiError(400, "Branch District does not belong to the Branch Bank");
    }
    if (String(district.regionId ?? regionId) !== String(regionId)) {
      throw new ApiError(400, "Branch District does not belong to the Branch Region");
    }
    regionName = region.name;
    districtName = district.districtName;
  } else if (branch.regionId || branch.districtId) {
    throw new ApiError(
      400,
      "Branch Region and District must both be absent or both be mapped",
    );
  }

  return {
    branchId: branch._id,
    branchCode: branch.branchCode,
    branchName: branch.branchName,
    address: branch.address,
    city: branch.city,
    bankId,
    bankName: bank.bankName,
    ...(regionId ? { regionId, regionName } : {}),
    ...(districtId ? { districtId, districtName } : {}),
    locationConfigured,
    ...(locationConfigured
      ? {
          location: {
            type: "Point",
            coordinates: [...coordinates],
          },
        }
      : {}),
    ...(locationConfigured && branch.locationCapturedAt
      ? { locationCapturedAt: branch.locationCapturedAt }
      : {}),
    ...(locationConfigured &&
    branch.locationAccuracy !== null &&
    branch.locationAccuracy !== undefined
      ? { locationAccuracy: branch.locationAccuracy }
      : {}),
    capturedAt: new Date(),
  };
};

// ============================================
// 1. CREATE JOB
// ============================================
export const createJob = asyncHandler(async (req, res) => {
  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  if (!isAdmin) throw new ApiError(403, "Only admins can create jobs");

  const {
    title,
    description,
    targetType,
    atmId,
    branchId,
    complaintId,
    customerId,
    workType,
    acSubType,
    priority,
  } = req.body;

  if (targetType === "BRANCH") {
    const branch = await Branch.findById(branchId).select(
      "bankId regionId districtId isActive isDeleted",
    );
    if (!branch || branch.isDeleted) {
      throw new ApiError(404, "Branch not found");
    }
    if (!branch.isActive) {
      throw new ApiError(400, "Branch is inactive");
    }

    const jobId = await generateJobId();
    const job = await withGeographyFence(
      {
        bankIds: branch.bankId ? [branch.bankId] : [],
        regionIds: branch.regionId ? [branch.regionId] : [],
        districtIds: branch.districtId ? [branch.districtId] : [],
      },
      async (session) => {
        const branchSnapshot = await captureBranchTargetSnapshot(
          branchId,
          session,
        );
        const jobData = {
          targetType: "BRANCH",
          jobId,
          jobNumber: jobId,
          title,
          description,
          branchId,
          branchSnapshot,
          ...(complaintId ? { complaintId } : {}),
          workType: workType || "repair",
          ...(acSubType ? { acSubType } : {}),
          priority: priority || "medium",
          status: JOB_STATUS.PENDING,
          createdBy: req.user._id,
        };
        if (complaintId) {
          return createJobWithComplaint({
            jobData,
            updatedBy: req.user._id,
            session,
          });
        }
        const [createdJob] = await Job.create([jobData], { session });
        return createdJob;
      },
    );

    await logJobHistory({
      jobId: job._id,
      action: "created",
      toStatus: JOB_STATUS.PENDING,
      performedBy: req.user._id,
      details: { title, branchId },
      req,
    });

    const populatedJob = await Job.findById(job._id)
      .populate("branchId", "branchCode branchName address city bankId regionId districtId location locationConfigured")
      .populate("createdBy", "firstName lastName");

    await publishJobUpdated({ job: populatedJob, action: "created" });

    return res
      .status(201)
      .json(
        new ApiResponse(
          201,
          withEffectiveTargetType(populatedJob),
          "Job created successfully",
        ),
      );
  }

  const atm = await ATM.findById(atmId);
  if (!atm || atm.isDeleted) throw new ApiError(404, "ATM not found");
  const jobId = await generateJobId();

  const job = await withDistrictGeographyFence([atm.districtId], async (session) => {
    const currentATM = await ATM.findById(atmId).session(session);
    if (!currentATM || currentATM.isDeleted) throw new ApiError(404, "ATM not found");
    if (String(currentATM.districtId) !== String(atm.districtId)) {
      throw new ApiError(409, "ATM geography changed; retry job creation");
    }

    const atmCustomerId = currentATM.customer?._id ?? currentATM.customer;
    if (customerId && !sameCustomerId(customerId, atmCustomerId)) {
      throw new ApiError(400, "Customer must match the ATM's assigned customer");
    }
    const jobData = {
      targetType: "ATM",
      jobId,
      jobNumber: jobId,
      title,
      description,
      atmId,
      complaintId,
      customerId: atmCustomerId,
      geographySnapshot: await captureATMGeographySnapshot(currentATM, session),
      workType: workType || "repair",
      ...(acSubType ? { acSubType } : {}),
      priority: priority || "medium",
      status: JOB_STATUS.PENDING,
      createdBy: req.user._id,
    };
    if (complaintId) {
      return createJobWithComplaint({
        jobData,
        updatedBy: req.user._id,
        session,
      });
    }
    const [createdJob] = await Job.create([jobData], { session });
    return createdJob;
  });

  await logJobHistory({
    jobId: job._id,
    action: "created",
    toStatus: JOB_STATUS.PENDING,
    performedBy: req.user._id,
    details: { title, atmId },
    req,
  });

  const populatedJob = await Job.findById(job._id)
    .populate(
      "atmId",
      "atmId clientAtmId locationName bank address districtId regionId",
    )
    // .populate("complaintId", "complaintNumber title")
    .populate("createdBy", "firstName lastName");

  await publishJobUpdated({ job: populatedJob, action: "created" });

  return res
    .status(201)
    .json(
      new ApiResponse(
        201,
        withEffectiveTargetType(populatedJob),
        "Job created successfully",
      ),
    );
});

// ============================================
// 2. ASSIGN JOB
// ============================================
export const assignJob = asyncHandler(async (req, res) => {
  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  if (!isAdmin) throw new ApiError(403, "Only admins can assign jobs");

  const { id } = req.params;
  const { employeeId } = req.body;

  const job = await Job.findById(id);
  if (!job || job.isDeleted) throw new ApiError(404, "Job not found");
  if (job.status !== JOB_STATUS.PENDING)
    throw new ApiError(400, `Cannot assign job with status: ${job.status}`);

  await findEmployeeEligibleForJob(job, employeeId);

  const oldStatus = job.status;
  const assignedAt = new Date();
  job.assignedEmployeeId = employeeId;
  job.assignedBy = req.user._id;
  job.status = JOB_STATUS.ASSIGNED;
  job.assignedAt = assignedAt;
  job.updatedBy = req.user._id;
  await job.save();

  await logJobHistory({
    jobId: job._id,
    action: "assigned",
    fromStatus: oldStatus,
    toStatus: JOB_STATUS.ASSIGNED,
    performedBy: req.user._id,
    details: { assignedTo: employeeId, assignedAt },
    req,
  });

  const populatedJob = await Job.findById(job._id)
    .populate("atmId", "atmId clientAtmId locationName bank address")
    .populate("assignedEmployeeId", "firstName lastName employeeCode")
    .populate("complaintId", "complaintNumber title");

  await publishJobUpdated({ job: populatedJob, action: "assigned" });
  await notifyAssignedJobEmployee(populatedJob, "assigned");

  return res
    .status(200)
    .json(new ApiResponse(200, populatedJob, "Job assigned successfully"));
});

// ============================================
// 3. ACCEPT JOB
// ============================================
export const acceptJob = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const job = await Job.findById(id);
  if (!job || job.isDeleted) throw new ApiError(404, "Job not found");
  if (job.assignedEmployeeId?.toString() !== req.user._id.toString())
    throw new ApiError(403, "This job is not assigned to you");
  if (job.status !== JOB_STATUS.ASSIGNED)
    throw new ApiError(400, `Cannot accept job with status: ${job.status}`);

  await assertEmployeeWorkEligible(req.user._id);

  const oldStatus = job.status;
  job.status = JOB_STATUS.ACCEPTED;
  job.acceptedAt = new Date();
  job.updatedBy = req.user._id;
  await job.save();

  await logJobHistory({
    jobId: job._id,
    action: "status_changed",
    fromStatus: oldStatus,
    toStatus: JOB_STATUS.ACCEPTED,
    performedBy: req.user._id,
    req,
  });

  const populatedJob = await Job.findById(job._id)
    .populate("atmId", "atmId clientAtmId locationName bank address")
    .populate("complaintId", "complaintNumber title");
  await publishJobUpdated({ job: populatedJob, action: "accepted" });
  return res
    .status(200)
    .json(new ApiResponse(200, populatedJob, "Job accepted successfully"));
});

// ============================================
// 4. START JOB
// ============================================
export const startJob = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const job = await Job.findById(id);
  if (!job || job.isDeleted) throw new ApiError(404, "Job not found");
  if (job.assignedEmployeeId?.toString() !== req.user._id.toString())
    throw new ApiError(403, "This job is not assigned to you");

  const validStatuses = [JOB_STATUS.ACCEPTED, JOB_STATUS.ON_HOLD];
  if (!validStatuses.includes(job.status))
    throw new ApiError(400, `Cannot start job with status: ${job.status}`);

  await assertEmployeeWorkEligible(req.user._id);

  const oldStatus = job.status;
  job.status = JOB_STATUS.IN_PROGRESS;
  job.startedAt = new Date();
  job.updatedBy = req.user._id;
  await job.save();

  await logJobHistory({
    jobId: job._id,
    action: "status_changed",
    fromStatus: oldStatus,
    toStatus: JOB_STATUS.IN_PROGRESS,
    performedBy: req.user._id,
    req,
  });

  const populatedJob = await Job.findById(job._id)
    .populate("atmId", "atmId clientAtmId locationName bank address")
    .populate("complaintId", "complaintNumber title");
  await publishJobUpdated({ job: populatedJob, action: "started" });
  return res
    .status(200)
    .json(new ApiResponse(200, populatedJob, "Job started successfully"));
});

// ============================================
// 5. COMPLETE JOB (with GPS)
// ============================================
export const completeJob = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const {
    gps,
    remarks,
    actualCleanerType,
    outsourcedCleanerName,
  } = req.body;

  const assertFreshGpsCapture = () => {
    const message = getGpsCaptureTimestampError(gps?.capturedAtMs);
    if (message) throw new ApiError(400, message);
  };
  assertFreshGpsCapture();

  const job = await Job.findById(id);
  if (!job || job.isDeleted) throw new ApiError(404, "Job not found");
  let completedJob;
  let completedAt;
  let distance;

  if (isRecurringCleaningJob(job)) {
    if (!actualCleanerType) {
      throw new ApiError(
        400,
        "actualCleanerType is required for recurring cleaning Jobs",
      );
    }

    const completion = await withMongoTransaction(async (session) => {
      const currentJob = await Job.findById(id).session(session);
      if (!currentJob || currentJob.isDeleted) {
        throw new ApiError(404, "Job not found");
      }

      const { employee, target, distance: gpsDistance, accuracy } =
        await validateEmployeeJobCompletion({
          job: currentJob,
          userId: req.user._id,
          gps,
          session,
        });
      assertFreshGpsCapture();
      const previousStatus = currentJob.status;
      const transactionCompletedAt = new Date();
      currentJob.status = JOB_STATUS.COMPLETED;
      currentJob.completedAt = transactionCompletedAt;
      currentJob.completionMethod = "EMPLOYEE_EVIDENCE";
      currentJob.completionRecordedBy = req.user._id;
      currentJob.employeeGpsAtCompletion = {
        latitude: gps.latitude,
        longitude: gps.longitude,
        accuracy: accuracy || null,
        timestamp: new Date(gps.capturedAtMs),
      };
      currentJob.gpsDistance = gpsDistance;
      currentJob.gpsValidated = true;
      currentJob.employeeRemarks = remarks || "";
      currentJob.updatedBy = req.user._id;
      await currentJob.save({ session });

      await logJobHistory({
        jobId: currentJob._id,
        action: "gps_validated",
        fromStatus: previousStatus,
        toStatus: JOB_STATUS.COMPLETED,
        performedBy: req.user._id,
        details: {
          gpsDistance,
          gpsAccuracy: accuracy,
          completedAt: transactionCompletedAt,
          employeeLocation: {
            latitude: gps.latitude,
            longitude: gps.longitude,
          },
          ...getGpsTargetHistoryDetails(target),
        },
        req,
        session,
      });

      await createOrUpdateEmployeeCleaningRecord({
        job: currentJob,
        responsibleEmployeeId: employee._id,
        submittedBy: req.user._id,
        actualCleanerType,
        outsourcedCleanerName,
        completedAt: transactionCompletedAt,
        remarks,
        evidencePhotoIds: [
          ...(currentJob.beforePhotos || []),
          ...(currentJob.afterPhotos || []),
        ],
        session,
      });

      return {
        job: currentJob,
        completedAt: transactionCompletedAt,
        distance: gpsDistance,
      };
    });
    completedJob = completion.job;
    completedAt = completion.completedAt;
    distance = completion.distance;
  } else {
    const { target, distance: gpsDistance, accuracy } =
      await validateEmployeeJobCompletion({
        job,
        userId: req.user._id,
        gps,
      });
    assertFreshGpsCapture();
    const oldStatus = job.status;
    completedAt = new Date();
    job.status = JOB_STATUS.COMPLETED;
    job.completedAt = completedAt;
    job.employeeGpsAtCompletion = {
      latitude: gps.latitude,
      longitude: gps.longitude,
      accuracy: accuracy || null,
      timestamp: new Date(gps.capturedAtMs),
    };
    job.gpsDistance = gpsDistance;
    job.gpsValidated = true;
    job.employeeRemarks = remarks || "";
    job.updatedBy = req.user._id;
    await job.save();

    await logJobHistory({
      jobId: job._id,
      action: "gps_validated",
      fromStatus: oldStatus,
      toStatus: JOB_STATUS.COMPLETED,
      performedBy: req.user._id,
      details: {
        gpsDistance,
        gpsAccuracy: accuracy,
        completedAt,
        employeeLocation: { latitude: gps.latitude, longitude: gps.longitude },
        ...getGpsTargetHistoryDetails(target),
      },
      req,
    });
    completedJob = job;
    distance = gpsDistance;
  }

  const populatedJob = await Job.findById(completedJob._id)
    .populate("atmId", "atmId clientAtmId locationName bank address")
    .populate(
      "branchId",
      "branchCode branchName address city location locationConfigured",
    )
    .populate("assignedEmployeeId", "firstName lastName")
    .populate("complaintId", "complaintNumber title");

  await publishJobUpdated({ job: populatedJob, action: "completed" });
  await notifyJobAdmins({
    job: completedJob,
    action: "completed",
    actorId: req.user._id,
    dedupeKey: `job:${job._id}:completed:${completedAt.getTime()}`,
  });

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        populatedJob,
        `Job completed. GPS validated: ${distance}m from ${
          getJobGpsTargetType(completedJob) === "BRANCH" ? "Branch" : "ATM"
        }.`,
      ),
    );
});

export const completeRecurringCleaningJobWithoutPhotos = asyncHandler(
  async (req, res) => {
    if (!["admin", "superAdmin"].includes(req.user.userType)) {
      throw new ApiError(
        403,
        "Only admins can complete recurring cleaning Jobs without photos",
      );
    }

    const { id } = req.params;
    const { completionNotes } = req.body;
    const completion = await withMongoTransaction(async (session) => {
      const job = await Job.findById(id).session(session);
      if (!job || job.isDeleted) throw new ApiError(404, "Job not found");
      if (!isRecurringCleaningJob(job)) {
        throw new ApiError(
          400,
          "Only recurring cleaning Jobs can be completed this way",
        );
      }
      if (!ADMIN_COMPLETION_ELIGIBLE_STATUSES.has(job.status)) {
        throw new ApiError(
          400,
          `Cannot complete job without photos with status: ${job.status}`,
        );
      }

      const previousStatus = job.status;
      const completedAt = new Date();
      job.status = JOB_STATUS.COMPLETED;
      job.completedAt = completedAt;
      job.completionMethod = "ADMIN_WITHOUT_PHOTOS";
      job.completionNotes = completionNotes;
      job.completionRecordedBy = req.user._id;
      job.updatedBy = req.user._id;
      await job.save({ session });

      await createAdminCleaningRecord({
        job,
        submittedBy: req.user._id,
        completedAt,
        completionNotes,
        session,
      });
      await logJobHistory({
        jobId: job._id,
        action: "admin_completed_without_photos",
        fromStatus: previousStatus,
        toStatus: JOB_STATUS.COMPLETED,
        performedBy: req.user._id,
        performedAt: completedAt,
        details: {
          completionMethod: job.completionMethod,
          completionNotes,
          completedAt,
        },
        req,
        session,
      });

      return { job, completedAt };
    });

    const populatedJob = await Job.findById(completion.job._id)
      .populate("atmId", "atmId clientAtmId locationName bank address")
      .populate("assignedEmployeeId", "firstName lastName")
      .populate("complaintId", "complaintNumber title");

    await publishJobUpdated({ job: populatedJob, action: "completed" });
    await notifyJobAdmins({
      job: completion.job,
      action: "adminCompletedWithoutPhotos",
      actorId: req.user._id,
      dedupeKey: `job:${completion.job._id}:admin-completed-without-photos:${completion.completedAt.getTime()}`,
    });

    return res
      .status(200)
      .json(
        new ApiResponse(
          200,
          populatedJob,
          "Recurring cleaning Job completed without photos",
        ),
      );
  },
);

// ============================================
// 6. VERIFY JOB
// ============================================
export const verifyJob = asyncHandler(async (req, res) => {
  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  if (!isAdmin) throw new ApiError(403, "Only admins can verify jobs");

  const { id } = req.params;
  const { action, remarks } = req.body;

  const job = await Job.findById(id);
  if (!job || job.isDeleted) throw new ApiError(404, "Job not found");
  if (job.status !== JOB_STATUS.COMPLETED)
    throw new ApiError(400, `Cannot verify job with status: ${job.status}`);

  const oldStatus = job.status;
  let returnedForRework = false;

  if (action === "verify") {
    if (
      !(
        isRecurringCleaningJob(job) &&
        job.completionMethod === "ADMIN_WITHOUT_PHOTOS"
      )
    ) {
      await assertCleaningEvidence(job);
    }
    job.status = JOB_STATUS.VERIFIED;
    job.verifiedAt = new Date();
    job.adminRemarks = remarks || "";
    await logJobHistory({
      jobId: job._id,
      action: "verified",
      fromStatus: oldStatus,
      toStatus: JOB_STATUS.VERIFIED,
      performedBy: req.user._id,
      details: { adminRemarks: remarks },
      req,
    });
  } else {
    returnedForRework = await rejectSubmissionForRework({
      job,
      req,
      remarks,
    });
  }

  if (action === "verify") {
    job.updatedBy = req.user._id;
    await job.save();
  }

  const populatedJob = await Job.findById(job._id)
    .populate("atmId", "atmId clientAtmId locationName bank address")
    .populate("assignedEmployeeId", "firstName lastName")
    .populate("complaintId", "complaintNumber title");
  await publishJobUpdated({
    job: populatedJob,
    action: action === "verify" ? "verified" : "rejected",
  });
  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        populatedJob,
        action === "verify"
          ? "Job verified"
          : returnedForRework
            ? "Job rejected and returned to the assigned employee for rework"
            : "Job rejected; Admin reassignment is required",
      ),
    );
});

// ============================================
// 7. APPROVE JOB
// ============================================
export const approveJob = asyncHandler(async (req, res) => {
  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  if (!isAdmin) throw new ApiError(403, "Only admins can approve jobs");

  const { id } = req.params;
  const { action, remarks } = req.body;

  const job = await Job.findById(id);
  if (!job || job.isDeleted) throw new ApiError(404, "Job not found");
  if (job.status !== JOB_STATUS.VERIFIED)
    throw new ApiError(400, `Cannot approve job with status: ${job.status}`);

  const oldStatus = job.status;
  let returnedForRework = false;

  if (action === "approve") {
    job.status = JOB_STATUS.APPROVED;
    job.approvedAt = new Date();
    job.adminRemarks = remarks || job.adminRemarks;
    await logJobHistory({
      jobId: job._id,
      action: "approved",
      fromStatus: oldStatus,
      toStatus: JOB_STATUS.APPROVED,
      performedBy: req.user._id,
      details: { adminRemarks: remarks },
      req,
    });
  } else {
    returnedForRework = await rejectSubmissionForRework({
      job,
      req,
      remarks,
    });
  }

  if (action === "approve") {
    job.updatedBy = req.user._id;
    await job.save();
  }

  const populatedJob = await Job.findById(job._id)
    .populate("atmId", "atmId clientAtmId locationName bank address")
    .populate("assignedEmployeeId", "firstName lastName")
    .populate("complaintId", "complaintNumber title");
  await publishJobUpdated({
    job: populatedJob,
    action: action === "approve" ? "approved" : "rejected",
  });
  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        populatedJob,
        action === "approve"
          ? "Job approved"
          : returnedForRework
            ? "Job rejected and returned to the assigned employee for rework"
            : "Job rejected; Admin reassignment is required",
      ),
    );
});

// ============================================
// 8. CLOSE JOB
// ============================================
export const closeJob = asyncHandler(async (req, res) => {
  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  if (!isAdmin) throw new ApiError(403, "Only admins can close jobs");

  const { id } = req.params;
  const job = await closeJobAndComplaint({
    jobId: id,
    closedBy: req.user._id,
  });

  await logJobHistory({
    jobId: job._id,
    action: "closed",
    fromStatus: JOB_STATUS.APPROVED,
    toStatus: JOB_STATUS.CLOSED,
    performedBy: req.user._id,
    req,
  });
  await publishJobUpdated({ job, action: "closed" });
  return res
    .status(200)
    .json(new ApiResponse(200, job, "Job closed successfully"));
});

export const cancelJob = asyncHandler(async (req, res) => {
  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  if (!isAdmin) throw new ApiError(403, "Only admins can cancel jobs");

  const job = await cancelJobAndPreserveComplaintHistory({
    jobId: req.params.id,
    cancelledBy: req.user._id,
    reason: req.body.reason,
    req,
  });

  await publishJobUpdated({ job, action: "cancelled" });

  return res
    .status(200)
    .json(new ApiResponse(200, job, "Job cancelled successfully"));
});

// ============================================
// 9. REASSIGN JOB
// ============================================
export const reassignJob = asyncHandler(async (req, res) => {
  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  if (!isAdmin) throw new ApiError(403, "Only admins can reassign jobs");

  const { id } = req.params;
  const { employeeId, reason } = req.body;

  const job = await Job.findById(id);
  if (!job || job.isDeleted) throw new ApiError(404, "Job not found");
  const reassignableStatuses = [
    JOB_STATUS.PENDING,
    JOB_STATUS.ASSIGNED,
    JOB_STATUS.ACCEPTED,
    JOB_STATUS.IN_PROGRESS,
    JOB_STATUS.ON_HOLD,
    JOB_STATUS.REJECTED,
  ];
  if (!reassignableStatuses.includes(job.status)) {
    throw new ApiError(400, `Cannot reassign job with status: ${job.status}`);
  }

  await findEmployeeEligibleForJob(job, employeeId);
  if (
    job.status !== JOB_STATUS.REJECTED &&
    job.assignedEmployeeId?.toString() === employeeId
  )
    throw new ApiError(400, "Job already assigned to this employee");

  const oldEmployeeId = job.assignedEmployeeId;
  const oldStatus = job.status;
  const assignedAt = new Date();
  const previousAttempt =
    oldStatus === JOB_STATUS.REJECTED
      ? getPreviousAttemptDetails(job)
      : undefined;
  if (oldStatus === JOB_STATUS.REJECTED) clearCurrentAttempt(job);

  job.reassignmentHistory.push({
    fromEmployee: oldEmployeeId,
    toEmployee: employeeId,
    reason,
    reassignedAt: assignedAt,
    reassignedBy: req.user._id,
  });

  job.isReassigned = true;
  job.assignedEmployeeId = employeeId;
  job.assignedBy = req.user._id;
  job.reassignmentReason = reason;
  job.status = JOB_STATUS.ASSIGNED;
  job.assignedAt = assignedAt;
  job.updatedBy = req.user._id;
  await job.save();

  await logJobHistory({
    jobId: job._id,
    action: "reassigned",
    fromStatus: oldStatus,
    toStatus: JOB_STATUS.ASSIGNED,
    performedBy: req.user._id,
    details: {
      fromEmployee: oldEmployeeId,
      toEmployee: employeeId,
      reason,
      assignedAt,
      ...(previousAttempt ? { previousAttempt } : {}),
    },
    req,
  });

  const populatedJob = await Job.findById(job._id)
    .populate("atmId", "atmId clientAtmId locationName bank address")
    .populate("assignedEmployeeId", "firstName lastName employeeCode")
    .populate("complaintId", "complaintNumber title");

  await publishJobUpdated({
    job: populatedJob,
    action: "reassigned",
    previousEmployeeId: oldEmployeeId,
  });
  await notifyAssignedJobEmployee(populatedJob, "reassigned");

  return res
    .status(200)
    .json(new ApiResponse(200, populatedJob, "Job reassigned successfully"));
});

// ============================================
// 10. GET ALL JOBS (filtered, paginated)
// ============================================
export const getAllJobs = asyncHandler(async (req, res) => {
  const {
    status,
    priority,
    workType,
    employeeId,
    atmId,
    historyKind,
    targetType,
    branchId,
    customerId,
    bank,
    bankId,
    districtId,
    regionId,
    fromDate,
    toDate,
    page = 1,
    limit = 10,
    search,
  } = req.validatedQuery ?? req.query;
  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  const isCustomer = req.user.userType === "customer";
  const customer = isCustomer
    ? await getActiveCustomerForUser(req.user)
    : null;
  if (isCustomer && (targetType === "BRANCH" || branchId)) {
    throw new ApiError(403, "Branch Jobs are not available to customers");
  }
  if (
    isCustomer &&
    status !== undefined &&
    !CUSTOMER_VISIBLE_JOB_STATUSES.includes(status)
  ) {
    throw new ApiError(400, "Invalid customer-visible job status");
  }

  if (bankId && !isAdmin) {
    throw new ApiError(403, "Only admins can filter jobs by bank");
  }
  for (const [field, value] of Object.entries({
    bankId,
    districtId,
    regionId,
  })) {
    if (
      value !== undefined &&
      value !== "" &&
      (typeof value !== "string" || !/^[0-9a-fA-F]{24}$/.test(value))
    ) {
      throw new ApiError(400, `Invalid ${field}`);
    }
  }

  const query = { isDeleted: false };

  if (!isAdmin) {
    if (req.user.userType === "employee")
      query.assignedEmployeeId = req.user._id;
  }

  if (status) query.status = status;
  if (priority) query.priority = priority;
  if (workType) query.workType = workType;
  if (employeeId && isAdmin) query.assignedEmployeeId = employeeId;
  if (isAdmin && atmId && historyKind) {
    query["recurringMaintenance.source"] = historyKind === "recurring" ? "RECURRING" : { $ne: "RECURRING" };
  }
  if (atmId) query.atmId = atmId;
  if (branchId) query.branchId = branchId;
  if (customerId && isAdmin) query.customerId = customerId;

  if (fromDate || toDate) {
    query.createdAt = {};
    if (fromDate) query.createdAt.$gte = new Date(fromDate);
    if (toDate) query.createdAt.$lte = new Date(toDate);
  }

  const atmConditions = [];
  if (bankId) atmConditions.push({ bankId });
  if (districtId) atmConditions.push({ districtId });
  if (regionId) atmConditions.push({ regionId });

  if (bank && isAdmin) {
    const matchingBanks = await Bank.find({
      $or: [
        { bankName: { $regex: escapeRegex(bank), $options: "i" } },
        { bankCode: { $regex: escapeRegex(bank), $options: "i" } },
      ],
    }).select("_id");

    atmConditions.push({
      bankId: { $in: matchingBanks.map((matchingBank) => matchingBank._id) },
    });
  }

  const targetConditions = [];
  let geography;
  if (atmConditions.length) {
    const scope = { $and: [{ isDeleted: false }, ...atmConditions] };
    const [atmIds, branchIds] = await Promise.all([
      ATM.distinct("_id", scope),
      Branch.distinct("_id", scope),
    ]);
    geography = {
      $or: [
        { atmId: { $in: atmIds } },
        { targetType: "BRANCH", branchId: { $in: branchIds } },
      ],
    };
    targetConditions.push(geography);
  }

  if (branchId && !/^[0-9a-fA-F]{24}$/.test(branchId)) {
    throw new ApiError(400, "Invalid branchId");
  }

  if (targetType === "ATM") {
    targetConditions.push({
      $or: [
        { targetType: "ATM" },
        { targetType: { $exists: false }, atmId: { $exists: true } },
      ],
    });
  } else if (targetType === "BRANCH") {
    targetConditions.push({ targetType: "BRANCH" });
  } else if (isCustomer) {
    targetConditions.push({
      $or: [
        { targetType: "ATM" },
        { targetType: { $exists: false }, atmId: { $exists: true } },
      ],
    });
  }
  if (targetConditions.length > 0) {
    query.$and = targetConditions;
  }

  if (search) {
    const matchingATMIds = await ATM.distinct("_id", {
      isDeleted: false,
      $or: [
        {
          clientAtmId: {
            $regex: escapeRegex(search.trim()),
            $options: "i",
          },
        },
        { atmId: { $regex: escapeRegex(search.trim()), $options: "i" } },
      ],
    });
    query.$or = [
      { jobId: { $regex: escapeRegex(search), $options: "i" } },
      { title: { $regex: escapeRegex(search), $options: "i" } },
      { atmId: { $in: matchingATMIds } },
    ];
  }

  if (isCustomer) {
    query.customerId = customer._id;
    query.status = status || { $in: CUSTOMER_VISIBLE_JOB_STATUSES };
  }

  const skip = (parseInt(page) - 1) * parseInt(limit);

  const jobs = await Job.find(query)
    .populate(
      "atmId",
      "atmId clientAtmId locationName bank address districtId regionId",
    )
    .populate(
      "branchId",
      "branchCode branchName address city bankId regionId districtId location locationConfigured",
    )
    .populate("assignedEmployeeId", isAdmin ? "firstName lastName employeeCode avatar.url" : "firstName lastName employeeCode")
    // .populate("complaintId", "complaintNumber title")
    .populate("createdBy", "firstName lastName")
    .sort({ createdAt: -1, _id: -1 })
    .skip(skip)
    .limit(parseInt(limit));

  const total = await Job.countDocuments(query);

  let statusCounts;
  if (geography && isAdmin && (bankId || districtId || regionId)) {
    const groupedCounts = await Job.aggregate([
      { $match: { isDeleted: false, ...geography } },
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
        },
      },
    ]);
    statusCounts = Object.fromEntries(
      Object.values(JOB_STATUS).map((jobStatus) => [
        jobStatus,
        groupedCounts.find((count) => count._id === jobStatus)?.count ?? 0,
      ]),
    );
  }

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        jobs: isCustomer
          ? jobs.map((job) => withEffectiveTargetType(toCustomerSafeJob(job)))
          : jobs.map(withEffectiveTargetType),
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total,
          totalPages: Math.ceil(total / parseInt(limit)),
        },
        ...(statusCounts ? { statusCounts } : {}),
      },
      "Jobs fetched successfully",
    ),
  );
});

// ============================================
// 11. GET JOB BY ID
// ============================================
export const getJobById = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!/^[0-9a-fA-F]{24}$/.test(id)) {
    throw new ApiError(404, "Job not found");
  }

  const isCustomer = req.user.userType === "customer";
  const customer = isCustomer
    ? await getActiveCustomerForUser(req.user)
    : null;
  const jobQuery = isCustomer
    ? Job.findOne({
        _id: id,
        customerId: customer._id,
        status: {
          $in: CUSTOMER_VISIBLE_JOB_STATUSES,
        },
        isDeleted: false,
      })
    : Job.findById(id);

  const job = await jobQuery
    .populate(
      "atmId",
      "atmId clientAtmId locationName bank address districtId regionId location locationConfigured locationRequestWindowOpen",
    )
    .populate(
      "branchId",
      "branchCode branchName address city bankId regionId districtId location locationConfigured locationCapturedAt locationAccuracy",
    )
    .populate("assignedEmployeeId", "firstName lastName phoneNumber")
    .populate("reassignmentHistory.fromEmployee", "firstName lastName")
    .populate("reassignmentHistory.toEmployee", "firstName lastName")
    .populate("reassignmentHistory.reassignedBy", "firstName lastName")
    .populate(
      "complaintId",
      "complaintNumber title description reportedBy reportedVia priority status reportedAt",
    )
    .populate("customerId", "customerName customerEmail customerPhone bankName")
    .populate("createdBy", "firstName lastName")
    .populate("assignedBy", "firstName lastName")
    .populate("updatedBy", "firstName lastName")
    .populate("cancelledBy", "firstName lastName")
    .populate("beforePhotos", "url thumbnailUrl photoType uploadedAt")
    .populate("afterPhotos", "url thumbnailUrl photoType uploadedAt");

  if (!job || job.isDeleted) throw new ApiError(404, "Job not found");

  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  const isAssigned =
    job.assignedEmployeeId?._id?.toString() === req.user._id.toString();
  if (!isCustomer && !isAdmin && !isAssigned) {
    throw new ApiError(403, "Access denied");
  }

  if (isCustomer) {
    return res
      .status(200)
      .json(
        new ApiResponse(
          200,
          withEffectiveTargetType(toCustomerSafeJob(job)),
          "Job fetched successfully",
        ),
      );
  }

  const responseJob = await addEmployeeCodes(job);

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        withEffectiveTargetType(responseJob),
        "Job fetched successfully",
      ),
    );
});

// ============================================
// 12. GET MY JOBS (Employee)
// ============================================
export const getMyJobs = asyncHandler(async (req, res) => {
  if (req.user.userType !== "employee")
    throw new ApiError(403, "Only employees");

  const {
    status,
    targetType,
    branchId,
    page = 1,
    limit = 10,
  } = req.validatedQuery ?? req.query;
  const query = { assignedEmployeeId: req.user._id, isDeleted: false };
  if (status) query.status = status;
  if (branchId) {
    if (!/^[0-9a-fA-F]{24}$/.test(branchId)) {
      throw new ApiError(400, "Invalid branchId");
    }
    query.branchId = branchId;
  }
  if (targetType === "ATM") {
    query.$and = [{
      $or: [
        { targetType: "ATM" },
        { targetType: { $exists: false }, atmId: { $exists: true } },
      ],
    }];
  } else if (targetType === "BRANCH") {
    query.targetType = "BRANCH";
  }

  const skip = (parseInt(page) - 1) * parseInt(limit);
  const jobs = await Job.find(query)
    .populate(
      "atmId",
      "atmId clientAtmId locationName bank address districtId regionId",
    )
    .populate(
      "branchId",
      "branchCode branchName address city bankId regionId districtId location locationConfigured",
    )
    .populate("complaintId", "complaintNumber title")
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(parseInt(limit));

  const total = await Job.countDocuments(query);

  const statusCountMatch = {
    assignedEmployeeId: req.user._id,
    isDeleted: false,
  };
  if (branchId) statusCountMatch.branchId = branchId;
  if (targetType === "ATM") {
    statusCountMatch.$and = [{
      $or: [
        { targetType: "ATM" },
        { targetType: { $exists: false }, atmId: { $exists: true } },
      ],
    }];
  } else if (targetType === "BRANCH") {
    statusCountMatch.targetType = "BRANCH";
  }

  const statusCounts = await Job.aggregate([
    { $match: statusCountMatch },
    { $group: { _id: "$status", count: { $sum: 1 } } },
  ]);

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        jobs: jobs.map(withEffectiveTargetType),
        statusCounts: statusCounts.reduce((acc, curr) => {
          acc[curr._id] = curr.count;
          return acc;
        }, {}),
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total,
          totalPages: Math.ceil(total / parseInt(limit)),
        },
      },
      "My jobs fetched successfully",
    ),
  );
});

// Completion counts are gps_validated submission events, including repeated rework submissions.
// The response contains currentAssignedJobs, completion, and current-attempt duration fields.
export const getMyJobPerformance = asyncHandler(async (req, res) => {
  if (req.user.userType !== "employee") {
    throw new ApiError(403, "Only employees can access their job performance");
  }

  const parsedQuery = myJobPerformanceQuerySchema.safeParse(req.query);
  if (!parsedQuery.success) {
    throw new ApiError(
      400,
      "Invalid job performance query",
      parsedQuery.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    );
  }

  const query = {
    period: "month",
    ...parsedQuery.data,
  };
  const performance = await getJobPerformanceForUser(req.user._id, query);

  return res.status(200).json(
    new ApiResponse(
      200,
      performance,
      "My job performance fetched successfully",
    ),
  );
});

// ============================================
// 13. GET JOB HISTORY
// ============================================
export const getJobHistory = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const isCustomer = req.user.userType === "customer";
  const job = await Job.findById(id);
  if (!job || job.isDeleted) {
    throw new ApiError(
      404,
      isCustomer ? "Job history not found" : "Job not found",
    );
  }

  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  const isAssigned =
    job.assignedEmployeeId?.toString() === req.user._id.toString();

  if (isCustomer) {
    const customer = await getActiveCustomerForUser(req.user);
    if (
      !sameCustomerId(job.customerId, customer._id) ||
      !isCustomerVisibleJob(job)
    ) {
      throw new ApiError(404, "Job history not found");
    }
  } else if (!isAdmin && !isAssigned) {
    throw new ApiError(403, "Access denied");
  }

  let historyQuery = JobHistory.find({ jobId: id });
  if (isCustomer) {
    historyQuery = historyQuery.select(
      "_id action fromStatus toStatus performedAt",
    );
  } else {
    historyQuery = historyQuery.populate(
      "performedBy",
      "firstName lastName userType",
    );
  }
  const history = await historyQuery.sort({ performedAt: -1 });

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        isCustomer ? history.map(toCustomerSafeHistory) : history,
        "Job history fetched",
      ),
    );
});

// ============================================
// 14. UPDATE JOB
// ============================================
export const updateJob = asyncHandler(async (req, res) => {
  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  if (!isAdmin) throw new ApiError(403, "Only admins");

  const { id } = req.params;
  const { title, description, priority, workType, acSubType } = req.body;

  const job = await Job.findById(id);
  if (!job || job.isDeleted) throw new ApiError(404, "Job not found");
  if (job.status === JOB_STATUS.CLOSED)
    throw new ApiError(400, "Cannot update closed job");

  if (title) job.title = title;
  if (description !== undefined) job.description = description;
  if (priority) job.priority = priority;
  if (workType !== undefined) {
    if (
      LEGACY_JOB_WORK_TYPES.includes(workType) &&
      workType !== job.workType
    ) {
      throw new ApiError(400, "Legacy work types cannot be assigned to jobs");
    }
    job.workType = workType;
    job.acSubType = workType === "ac" ? acSubType : undefined;
  } else if (acSubType !== undefined) {
    if (job.workType !== "ac") {
      throw new ApiError(400, "AC sub-type is only valid for AC work");
    }
    job.acSubType = acSubType;
  }
  job.updatedBy = req.user._id;
  await job.save();

  const populatedJob = await Job.findById(job._id)
    .populate("atmId", "atmId clientAtmId locationName bank address")
    .populate("assignedEmployeeId", "firstName lastName")
    .populate("complaintId", "complaintNumber title");

  await publishJobUpdated({ job: populatedJob, action: "updated" });

  return res
    .status(200)
    .json(new ApiResponse(200, populatedJob, "Job updated"));
});

// ============================================
// 15. DELETE JOB (soft)
// ============================================
export const deleteJob = asyncHandler(async (req, res) => {
  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  if (!isAdmin) throw new ApiError(403, "Only admins");

  const { id } = req.params;
  const job = await softDeleteJobAndUnlinkComplaint({
    jobId: id,
    deletedBy: req.user._id,
  });

  await deleteJobPhotos(id);

  await logJobHistory({
    jobId: job._id,
    action: "closed",
    fromStatus: job.status,
    toStatus: "DELETED",
    performedBy: req.user._id,
    details: { deleted: true },
    req,
  });
  await publishJobUpdated({ job, action: "deleted" });
  return res.status(200).json(new ApiResponse(200, null, "Job deleted"));
});

// ============================================
// 16. HOLD JOB
// ============================================
export const holdJob = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { reason } = req.body;
  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);

  const job = await Job.findById(id);
  if (!job || job.isDeleted) throw new ApiError(404, "Job not found");
  if (
    !isAdmin &&
    job.assignedEmployeeId?.toString() !== req.user._id.toString()
  )
    throw new ApiError(403, "Not your job");

  if (job.status !== JOB_STATUS.IN_PROGRESS)
    throw new ApiError(400, `Cannot hold job with status: ${job.status}`);

  const oldStatus = job.status;
  job.status = JOB_STATUS.ON_HOLD;
  job.employeeRemarks = reason || job.employeeRemarks;
  job.updatedBy = req.user._id;
  await job.save();

  await logJobHistory({
    jobId: job._id,
    action: "status_changed",
    fromStatus: oldStatus,
    toStatus: JOB_STATUS.ON_HOLD,
    performedBy: req.user._id,
    details: { holdReason: reason },
    req,
  });
  await publishJobUpdated({ job, action: "held" });
  return res.status(200).json(new ApiResponse(200, job, "Job put on hold"));
});
