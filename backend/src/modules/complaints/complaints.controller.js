import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";
import ApiError from "../../utils/ApiError.js";
import Complaint from "./complaints.model.js";
import ATM from "../atms/atm.model.js";
import Branch from "../branches/branch.model.js";
import Customer from "../customers/customer.model.js";
import User from "../users/user.model.js";
import Job from "../jobs/jobs.model.js";
import {
  assertComplaintJobTargetMatches,
  linkComplaintAndJob,
  softDeleteComplaintAndUnlinkJob,
  unlinkComplaintAndJob,
} from "./complaintJobIntegrity.service.js";
import { escapeRegex } from "../../utils/geographicQuery.js";

// ============================================
// HELPERS
// ============================================

const generateComplaintId = async () => {
  const date = new Date();
  const dateStr = date.toISOString().slice(0, 10).replace(/-/g, "");
  const startOfDay = new Date(date.setHours(0, 0, 0, 0));
  const endOfDay = new Date(date.setHours(23, 59, 59, 999));

  const count = await Complaint.countDocuments({
    createdAt: { $gte: startOfDay, $lt: endOfDay },
  });

  return `COMP-${dateStr}-${String(count + 1).padStart(3, "0")}`;
};

const isValidObjectId = (value) =>
  typeof value === "string" && /^[0-9a-fA-F]{24}$/.test(value);

const sameReference = (left, right) =>
  String(left?._id ?? left ?? "") === String(right?._id ?? right ?? "");

const captureBranchComplaintSnapshot = async (branchId) => {
  const branch = await Branch.findById(branchId)
    .populate("bankId", "bankName bankCode isActive")
    .populate("regionId", "name isActive geographyStatus bankId")
    .populate(
      "districtId",
      "districtName isActive geographyStatus bankId regionId",
    );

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
    if (!regionId || !districtId || !region?.name || !district?.districtName) {
      throw new ApiError(400, "Branch geography details are incomplete");
    }
    if (region.isActive === false || district.isActive === false) {
      throw new ApiError(400, "Branch geography is inactive");
    }
    if (
      region.geographyStatus !== "MAPPED" ||
      district.geographyStatus !== "MAPPED"
    ) {
      throw new ApiError(400, "Branch geography is not mapped");
    }
    if (!sameReference(region.bankId ?? bankId, bankId)) {
      throw new ApiError(400, "Branch Region does not belong to the Branch Bank");
    }
    if (!sameReference(district.bankId ?? bankId, bankId)) {
      throw new ApiError(400, "Branch District does not belong to the Branch Bank");
    }
    if (!sameReference(district.regionId ?? regionId, regionId)) {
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

const populateComplaint = (query, includeJobLinkHistory = false) => {
  let populatedQuery = query
    .populate(
      "atmId",
      "atmId clientAtmId locationName bank address districtId regionId location installationType",
    )
    .populate(
      "branchId",
      "branchCode branchName address city bankId regionId districtId geographyStatus",
    )
    .populate("customerId", "customerName")
    .populate("jobId", "jobId status title assignedEmployeeId")
    .populate("createdBy", "firstName lastName email")
    .populate("updatedBy", "firstName lastName email")
    .populate("resolvedBy", "firstName lastName email")
    .populate("closedBy", "firstName lastName email");

  if (includeJobLinkHistory) {
    populatedQuery = populatedQuery.populate(
      "jobLinkHistory.jobId",
      "jobId jobNumber status title cancelledAt cancellationReason",
    );
  }

  return populatedQuery;
};

// Status transition rules
const VALID_STATUS_TRANSITIONS = {
  OPEN: ["ASSIGNED", "CANCELLED"],
  ASSIGNED: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["RESOLVED", "CANCELLED"],
  RESOLVED: ["CLOSED"],
  CLOSED: [],
  CANCELLED: [],
};

const assertStatusMatchesLinkedJob = async (complaint, status) => {
  if (!["ASSIGNED", "IN_PROGRESS", "RESOLVED", "CLOSED"].includes(status)) {
    return;
  }

  if (!complaint.jobId) {
    throw new ApiError(400, `${status} complaints must have a linked Job`);
  }

  const job = await Job.findById(complaint.jobId);
  if (
    !job ||
    job.isDeleted ||
    job.complaintId?.toString() !== complaint._id.toString()
  ) {
    throw new ApiError(400, "Complaint must have a valid active linked Job");
  }
  assertComplaintJobTargetMatches(complaint, job);

  if (status === "IN_PROGRESS" && job.status !== "IN_PROGRESS") {
    throw new ApiError(
      400,
      "Complaint can be IN_PROGRESS only when its Job is IN_PROGRESS",
    );
  }

  if (
    status === "RESOLVED" &&
    !["COMPLETED", "VERIFIED", "APPROVED", "CLOSED"].includes(job.status)
  ) {
    throw new ApiError(
      400,
      "Complaint can be RESOLVED only after its Job is completed, verified, or approved",
    );
  }

  if (status === "CLOSED" && job.status !== "CLOSED") {
    throw new ApiError(400, "Complaint can be CLOSED only when its Job is CLOSED");
  }
};

// ============================================
// 1. CREATE COMPLAINT
// ============================================
export const createComplaint = asyncHandler(async (req, res) => {
  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  if (!isAdmin) {
    throw new ApiError(403, "Only admins can create complaints");
  }

  const {
    title,
    natureOfWork,
    description,
    targetType: requestedTargetType,
    atmId,
    branchId,
    customerId,
    reportedBy,
    complaintRaisingPersonPhone,
    whoToBill,
    followUpContactNumber,
    address,
    reportedVia = "phone",
    priority = "MEDIUM",
  } = req.body;

  const targetType = requestedTargetType ?? (atmId ? "ATM" : undefined);
  const normalizedNatureOfWork = natureOfWork ?? description;
  let branchSnapshot;

  if (targetType === "ATM") {
    const atm = await ATM.findById(atmId);
    if (!atm || atm.isDeleted) {
      throw new ApiError(404, "ATM not found or has been removed");
    }
  } else if (targetType === "BRANCH") {
    branchSnapshot = await captureBranchComplaintSnapshot(branchId);
  } else {
    throw new ApiError(400, "Select an ATM or Branch target");
  }

  if (customerId != null) {
    if (!isValidObjectId(customerId)) {
      throw new ApiError(400, "Invalid customer ID");
    }

    const customer = await Customer.findById(customerId);
    if (!customer) {
      throw new ApiError(404, "Customer not found");
    }
  }

  const complaintNumber = await generateComplaintId();

  const complaint = await Complaint.create({
    complaintNumber,
    title,
    description: normalizedNatureOfWork,
    targetType,
    ...(targetType === "ATM" ? { atmId } : {}),
    ...(targetType === "BRANCH" ? { branchId, branchSnapshot } : {}),
    customerId: customerId || null,
    reportedBy: reportedBy?.trim() || "Unknown",
    complaintRaisingPersonPhone,
    whoToBill,
    followUpContactNumber,
    address,
    reportedVia,
    priority,
    status: "OPEN",
    createdBy: req.user._id,
  });

  const populatedComplaint = await populateComplaint(
    Complaint.findById(complaint._id),
  );

  return res
    .status(201)
    .json(
      new ApiResponse(
        201,
        populatedComplaint,
        `Complaint ${complaintNumber} created successfully`,
      ),
    );
});

// ============================================
// 2. GET ALL COMPLAINTS
// ============================================
export const getAllComplaints = asyncHandler(async (req, res) => {
  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  if (!isAdmin) {
    throw new ApiError(403, "Access denied");
  }

  const {
    status,
    priority,
    targetType,
    atmId,
    branchId,
    customerId,
    fromDate,
    toDate,
    page = 1,
    limit = 10,
    search,
    sortBy = "createdAt",
    sortOrder = "desc",
  } = req.query;

  const query = { isDeleted: false };

  if (status) query.status = status;
  if (priority) query.priority = priority;
  if (
    targetType !== undefined &&
    (typeof targetType !== "string" ||
      !["ATM", "BRANCH", "ALL"].includes(targetType))
  ) {
    throw new ApiError(400, "Invalid targetType");
  }
  if (atmId && !isValidObjectId(atmId)) {
    throw new ApiError(400, "Invalid ATM ID");
  }
  if (branchId && !isValidObjectId(branchId)) {
    throw new ApiError(400, "Invalid Branch ID");
  }
  if (atmId && branchId) {
    throw new ApiError(400, "Filter by either an ATM or a Branch, not both");
  }
  if (targetType === "ATM" && branchId) {
    throw new ApiError(400, "ATM filters cannot include a Branch ID");
  }
  if (targetType === "BRANCH" && atmId) {
    throw new ApiError(400, "Branch filters cannot include an ATM ID");
  }

  if (atmId) query.atmId = atmId;
  if (branchId) query.branchId = branchId;
  if (targetType === "BRANCH") query.targetType = "BRANCH";

  const andConditions = [];
  if (targetType === "ATM") {
    andConditions.push({
      $or: [
        { targetType: "ATM" },
        { targetType: { $exists: false }, atmId: { $exists: true } },
      ],
    });
  }
  if (customerId) {
    if (!isValidObjectId(customerId)) {
      throw new ApiError(400, "Invalid customer ID");
    }

    const customer = await Customer.findById(customerId);
    if (!customer) {
      throw new ApiError(404, "Customer not found");
    }
    query.customerId = customer._id;
  }

  if (fromDate || toDate) {
    query.createdAt = {};
    if (fromDate) query.createdAt.$gte = new Date(fromDate);
    if (toDate) query.createdAt.$lte = new Date(toDate);
  }

  if (search?.trim()) {
    const escapedSearch = escapeRegex(search.trim());
    const searchRegex = { $regex: escapedSearch, $options: "i" };
    const matchingATMIds = await ATM.distinct("_id", {
      isDeleted: false,
      $or: [
        { clientAtmId: { $regex: escapedSearch, $options: "i" } },
        { atmId: { $regex: escapedSearch, $options: "i" } },
      ],
    });
    andConditions.push({
      $or: [
        { complaintNumber: searchRegex },
        { title: searchRegex },
        { reportedBy: searchRegex },
        { atmId: { $in: matchingATMIds } },
        { "branchSnapshot.branchCode": searchRegex },
        { "branchSnapshot.branchName": searchRegex },
      ],
    });
  }
  if (andConditions.length > 0) query.$and = andConditions;

  const pageNum = Math.max(1, parseInt(page));
  const limitNum = Math.min(100, Math.max(1, parseInt(limit)));
  const skip = (pageNum - 1) * limitNum;

  const sortDirection = sortOrder === "asc" ? 1 : -1;
  const sortOptions = { [sortBy]: sortDirection };

  const [complaints, total, statusCounts, priorityCounts] = await Promise.all([
    populateComplaint(
      Complaint.find(query).sort(sortOptions).skip(skip).limit(limitNum),
    ),
    Complaint.countDocuments(query),
    Complaint.aggregate([
      { $match: { isDeleted: false } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    Complaint.aggregate([
      { $match: { isDeleted: false } },
      { $group: { _id: "$priority", count: { $sum: 1 } } },
    ]),
  ]);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayCount = await Complaint.countDocuments({
    createdAt: { $gte: today },
    isDeleted: false,
  });

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        complaints,
        stats: {
          statusCounts: statusCounts.reduce((acc, curr) => {
            acc[curr._id] = curr.count;
            return acc;
          }, {}),
          priorityCounts: priorityCounts.reduce((acc, curr) => {
            acc[curr._id] = curr.count;
            return acc;
          }, {}),
          today: todayCount,
          total: statusCounts.reduce((sum, row) => sum + row.count, 0),
        },
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          totalPages: Math.ceil(total / limitNum),
          hasNext: pageNum * limitNum < total,
          hasPrev: pageNum > 1,
        },
      },
      "Complaints fetched successfully",
    ),
  );
});

// ============================================
// 3. GET COMPLAINT BY ID
// ============================================
export const getComplaintById = asyncHandler(async (req, res) => {
  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  if (!isAdmin) {
    throw new ApiError(403, "Access denied");
  }

  const { id } = req.params;

  const complaint = await populateComplaint(Complaint.findById(id), true);

  if (!complaint || complaint.isDeleted) {
    throw new ApiError(404, "Complaint not found");
  }

  return res
    .status(200)
    .json(new ApiResponse(200, complaint, "Complaint fetched successfully"));
});

// ============================================
// 4. UPDATE COMPLAINT
// ============================================
export const updateComplaint = asyncHandler(async (req, res) => {
  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  if (!isAdmin) {
    throw new ApiError(403, "Access denied");
  }

  const { id } = req.params;
  const {
    title,
    natureOfWork,
    description,
    status,
    reportedBy,
    complaintRaisingPersonPhone,
    whoToBill,
    followUpContactNumber,
    address,
    reportedVia,
    priority,
    resolutionNotes,
    closureReason,
  } = req.body;

  const complaint = await Complaint.findById(id);
  if (!complaint || complaint.isDeleted) {
    throw new ApiError(404, "Complaint not found");
  }

  if (["CLOSED", "CANCELLED"].includes(complaint.status)) {
    throw new ApiError(
      400,
      `Cannot update a ${complaint.status.toLowerCase()} complaint`,
    );
  }

  if (title !== undefined) complaint.title = title;
  if (natureOfWork !== undefined || description !== undefined) {
    complaint.description = natureOfWork ?? description;
  }
  if (reportedBy !== undefined) complaint.reportedBy = reportedBy;
  if (complaintRaisingPersonPhone !== undefined) {
    complaint.complaintRaisingPersonPhone = complaintRaisingPersonPhone;
  }
  if (whoToBill !== undefined) complaint.whoToBill = whoToBill;
  if (followUpContactNumber !== undefined) {
    complaint.followUpContactNumber = followUpContactNumber;
  }
  if (address !== undefined) complaint.address = address;
  if (reportedVia !== undefined) complaint.reportedVia = reportedVia;
  if (priority !== undefined) complaint.priority = priority;

  if (status && status !== complaint.status) {
    const allowedNext = VALID_STATUS_TRANSITIONS[complaint.status] || [];
    if (!allowedNext.includes(status)) {
      throw new ApiError(
        400,
        `Cannot transition from ${complaint.status} to ${status}. Allowed: ${allowedNext.join(", ") || "none"}`,
      );
    }

    await assertStatusMatchesLinkedJob(complaint, status);
    complaint.status = status;

    if (status === "RESOLVED") {
      complaint.resolvedAt = new Date();
      complaint.resolvedBy = req.user._id;
      if (resolutionNotes) complaint.resolutionNotes = resolutionNotes;
    }

    if (status === "CLOSED") {
      complaint.closedAt = new Date();
      complaint.closedBy = req.user._id;
      if (closureReason) complaint.closureReason = closureReason;
    }
  }

  complaint.updatedBy = req.user._id;
  await complaint.save();

  const populatedComplaint = await populateComplaint(
    Complaint.findById(complaint._id),
  );

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        populatedComplaint,
        "Complaint updated successfully",
      ),
    );
});

// ============================================
// 5. DELETE COMPLAINT (Soft Delete)
// ============================================
export const deleteComplaint = asyncHandler(async (req, res) => {
  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  if (!isAdmin) {
    throw new ApiError(403, "Access denied");
  }

  const { id } = req.params;

  const complaint = await softDeleteComplaintAndUnlinkJob({
    complaintId: id,
    deletedBy: req.user._id,
  });

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        { complaintNumber: complaint.complaintNumber },
        "Complaint deleted successfully",
      ),
    );
});

// ============================================
// 6. LINK COMPLAINT TO JOB
// ============================================
export const linkComplaintToJob = asyncHandler(async (req, res) => {
  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  if (!isAdmin) {
    throw new ApiError(403, "Access denied");
  }

  const { id } = req.params;
  const { jobId } = req.body;

  const complaint = await linkComplaintAndJob({
    complaintId: id,
    jobId,
    updatedBy: req.user._id,
  });

  const populatedComplaint = await populateComplaint(
    Complaint.findById(complaint._id),
  );

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        populatedComplaint,
        "Complaint linked to job successfully",
      ),
    );
});

// ============================================
// 7. UNLINK COMPLAINT FROM JOB
// ============================================
export const unlinkComplaintFromJob = asyncHandler(async (req, res) => {
  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  if (!isAdmin) {
    throw new ApiError(403, "Access denied");
  }

  const { id } = req.params;

  const complaint = await unlinkComplaintAndJob({
    complaintId: id,
    updatedBy: req.user._id,
  });

  const populatedComplaint = await populateComplaint(
    Complaint.findById(complaint._id),
  );

  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        populatedComplaint,
        "Complaint unlinked from job successfully",
      ),
    );
});

// ============================================
// 8. GET COMPLAINTS BY ATM
// ============================================
export const getComplaintsByAtm = asyncHandler(async (req, res) => {
  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  if (!isAdmin) {
    throw new ApiError(403, "Access denied");
  }

  const { atmId } = req.params;
  const { status, page = 1, limit = 10 } = req.query;

  const query = { atmId, isDeleted: false };
  if (status) query.status = status;

  const pageNum = Math.max(1, parseInt(page));
  const limitNum = Math.min(50, Math.max(1, parseInt(limit)));
  const skip = (pageNum - 1) * limitNum;

  const [complaints, total] = await Promise.all([
    populateComplaint(
      Complaint.find(query).sort({ createdAt: -1 }).skip(skip).limit(limitNum),
    ),
    Complaint.countDocuments(query),
  ]);

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        complaints,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          totalPages: Math.ceil(total / limitNum),
        },
      },
      "ATM complaints fetched successfully",
    ),
  );
});

// ============================================
// 9. GET COMPLAINT STATS
// ============================================
export const getComplaintStats = asyncHandler(async (req, res) => {
  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  if (!isAdmin) {
    throw new ApiError(403, "Access denied");
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const thisWeekStart = new Date(today);
  thisWeekStart.setDate(today.getDate() - today.getDay());

  const thisMonthStart = new Date(today.getFullYear(), today.getMonth(), 1);

  const [
    total,
    openCount,
    assignedCount,
    inProgressCount,
    resolvedCount,
    closedCount,
    cancelledCount,
    todayCount,
    thisWeekCount,
    thisMonthCount,
    criticalCount,
    highCount,
    avgResolutionTime,
  ] = await Promise.all([
    Complaint.countDocuments({ isDeleted: false }),
    Complaint.countDocuments({ status: "OPEN", isDeleted: false }),
    Complaint.countDocuments({ status: "ASSIGNED", isDeleted: false }),
    Complaint.countDocuments({ status: "IN_PROGRESS", isDeleted: false }),
    Complaint.countDocuments({ status: "RESOLVED", isDeleted: false }),
    Complaint.countDocuments({ status: "CLOSED", isDeleted: false }),
    Complaint.countDocuments({ status: "CANCELLED", isDeleted: false }),
    Complaint.countDocuments({ createdAt: { $gte: today }, isDeleted: false }),
    Complaint.countDocuments({
      createdAt: { $gte: thisWeekStart },
      isDeleted: false,
    }),
    Complaint.countDocuments({
      createdAt: { $gte: thisMonthStart },
      isDeleted: false,
    }),
    Complaint.countDocuments({
      priority: "CRITICAL",
      status: { $nin: ["CLOSED", "CANCELLED"] },
      isDeleted: false,
    }),
    Complaint.countDocuments({
      priority: "HIGH",
      status: { $nin: ["CLOSED", "CANCELLED"] },
      isDeleted: false,
    }),
    Complaint.aggregate([
      {
        $match: {
          status: { $in: ["RESOLVED", "CLOSED"] },
          resolvedAt: { $exists: true },
          isDeleted: false,
        },
      },
      {
        $group: {
          _id: null,
          avgHours: {
            $avg: {
              $divide: [
                { $subtract: ["$resolvedAt", "$createdAt"] },
                1000 * 60 * 60,
              ],
            },
          },
        },
      },
    ]),
  ]);

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        overview: {
          total,
          open: openCount,
          assigned: assignedCount,
          inProgress: inProgressCount,
          resolved: resolvedCount,
          closed: closedCount,
          cancelled: cancelledCount,
        },
        timeBased: {
          today: todayCount,
          thisWeek: thisWeekCount,
          thisMonth: thisMonthCount,
        },
        priority: {
          criticalOpen: criticalCount,
          highOpen: highCount,
        },
        performance: {
          avgResolutionHours: avgResolutionTime[0]?.avgHours
            ? Math.round(avgResolutionTime[0].avgHours * 100) / 100
            : 0,
          resolutionRate:
            total > 0
              ? Math.round(((resolvedCount + closedCount) / total) * 100)
              : 0,
        },
      },
      "Complaint statistics fetched successfully",
    ),
  );
});

// ============================================
// 10. GET COMPLAINTS BY CUSTOMER
// ============================================
export const getComplaintsByCustomer = asyncHandler(async (req, res) => {
  const isAdmin = ["admin", "superAdmin"].includes(req.user.userType);
  if (!isAdmin) {
    throw new ApiError(403, "Access denied");
  }

  const { customerId } = req.params;
  const { status, page = 1, limit = 10 } = req.query;

  if (!isValidObjectId(customerId)) {
    throw new ApiError(400, "Invalid customer ID");
  }

  const customer = await Customer.findById(customerId);
  if (!customer) {
    throw new ApiError(404, "Customer not found");
  }

  const query = { customerId: customer._id, isDeleted: false };
  if (status) query.status = status;

  const pageNum = Math.max(1, parseInt(page));
  const limitNum = Math.min(50, Math.max(1, parseInt(limit)));
  const skip = (pageNum - 1) * limitNum;

  const [complaints, total] = await Promise.all([
    populateComplaint(
      Complaint.find(query).sort({ createdAt: -1 }).skip(skip).limit(limitNum),
    ),
    Complaint.countDocuments(query),
  ]);

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        complaints,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          totalPages: Math.ceil(total / limitNum),
        },
      },
      "Customer complaints fetched successfully",
    ),
  );
});
