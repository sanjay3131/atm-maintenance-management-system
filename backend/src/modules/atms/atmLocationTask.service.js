import mongoose from "mongoose";
import ApiError from "../../utils/ApiError.js";
import ATMLocationRequest from "./atmLocationRequest.model.js";
import ATMLocationTask from "./atmLocationTask.model.js";
import Employee from "../employees/employee.model.js";
import {
  assertTargetReferences,
  bumpLocationTargetRevision,
  getLocationTargetFields,
  getLocationTargetFilter,
  loadLocationTarget,
} from "./locationWorkflowTarget.service.js";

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
  session ? query.session(session) : query;

const isDuplicateKeyError = (error) => error?.code === 11000;

const isTransientTransactionError = (error) =>
  (typeof error?.hasErrorLabel === "function" &&
    error.hasErrorLabel("TransientTransactionError")) ||
  (Array.isArray(error?.errorLabels) &&
    error.errorLabels.includes("TransientTransactionError"));

const loadEligibleEmployee = async (employeeId, session) => {
  const employee = await sessionQuery(Employee.findById(employeeId), session)
    .populate("userId", "userType status");
  if (!employee) throw new ApiError(404, "Employee not found");
  if (employee.status !== "active") {
    throw new ApiError(400, "Employee is inactive");
  }
  if (
    employee.userId?.userType !== "employee" ||
    employee.userId?.status !== "active"
  ) {
    throw new ApiError(400, "Employee's linked User is not an active employee");
  }
  return employee;
};

const assertTaskTypeMatchesTarget = (taskType, target, targetType) => {
  const label = targetType === "BRANCH" ? "Branch" : "ATM";
  if (taskType === "INITIAL_COLLECTION" && target.locationConfigured === true) {
    throw new ApiError(
      409,
      `Initial collection tasks are only valid for ${label}s without a confirmed location`,
    );
  }
  if (taskType === "LOCATION_CORRECTION" && target.locationConfigured !== true) {
    throw new ApiError(
      409,
      `Location correction tasks require an existing confirmed ${label} location`,
    );
  }
};

const asTaskResult = (task) => ({
  _id: task._id,
  targetType: task.targetType ?? "ATM",
  atmId: task.atmId,
  branchId: task.branchId,
  assignedEmployeeId: task.assignedEmployeeId,
  taskType: task.taskType,
  status: task.status,
  active: task.active,
  createdBy: task.createdBy,
  correctionReason: task.correctionReason,
  locationRequestId: task.locationRequestId,
  assignmentHistory: task.assignmentHistory,
  completedAt: task.completedAt,
  completedBy: task.completedBy,
  heldAt: task.heldAt,
  heldBy: task.heldBy,
  resumedAt: task.resumedAt,
  resumedBy: task.resumedBy,
  cancelledAt: task.cancelledAt,
  cancelledBy: task.cancelledBy,
  cancellationReason: task.cancellationReason,
  createdAt: task.createdAt,
  updatedAt: task.updatedAt,
});

const validateBatch = (tasks) => {
  const seen = new Set();
  const errors = [];
  tasks.forEach((task, index) => {
    let target;
    try {
      target = assertTargetReferences(task);
    } catch (error) {
      errors.push({
        index,
        atmId: task.atmId,
        branchId: task.branchId,
        message: error.message,
      });
      return;
    }
    const key = `${target.targetType}:${String(target.targetId).toLowerCase()}`;
    if (seen.has(key)) {
      errors.push({
        index,
        targetType: target.targetType,
        targetId: target.targetId,
        message: `A ${target.targetType === "BRANCH" ? "Branch" : "ATM"} may appear only once in a bulk assignment`,
      });
    }
    seen.add(key);
  });
  if (errors.length) {
    throw new ApiError(400, "Bulk location task validation failed", errors);
  }
};

export const createBulkATMLocationTasks = async ({ tasks, adminId }) => {
  validateBatch(tasks);
  try {
    return await withTransaction(async (session) => {
      const errors = [];
      const validated = [];
      const targetRefs = tasks
        .map((taskInput) => ({
          ...assertTargetReferences(taskInput),
        }))
        .sort((left, right) =>
          `${left.targetType}:${left.targetId}`.localeCompare(
            `${right.targetType}:${right.targetId}`,
          ),
        );
      const lockFailures = new Map();
      for (const { targetType, targetId } of targetRefs) {
        const key = `${targetType}:${String(targetId).toLowerCase()}`;
        if (lockFailures.has(key)) continue;
        try {
          const locked = await bumpLocationTargetRevision(
            targetType,
            targetId,
            session,
          );
          if (!locked) {
            throw new ApiError(
              404,
              targetType === "BRANCH" ? "Branch not found" : "ATM not found",
            );
          }
        } catch (error) {
          if (isTransientTransactionError(error)) throw error;
          lockFailures.set(key, error);
        }
      }

      for (const [index, taskInput] of tasks.entries()) {
        try {
          const { targetType, targetId } = assertTargetReferences(taskInput);
          const lockFailure = lockFailures.get(
            `${targetType}:${String(targetId).toLowerCase()}`,
          );
          if (lockFailure) throw lockFailure;
          const target = await loadLocationTarget(targetType, targetId, {
            session,
            activeBranch: targetType === "BRANCH",
          });
          const employee = await loadEligibleEmployee(
            taskInput.employeeId,
            session,
          );
          assertTaskTypeMatchesTarget(taskInput.taskType, target, targetType);
          const targetFilter = getLocationTargetFilter(targetType, target._id);
          const existing = await sessionQuery(
            ATMLocationTask.findOne({ ...targetFilter, active: true }),
            session,
          );
          if (existing) {
            throw new ApiError(
              409,
              `${targetType === "BRANCH" ? "Branch" : "ATM"} already has an active location task`,
            );
          }
          const pendingRequest = await sessionQuery(
            ATMLocationRequest.findOne({
              ...targetFilter,
              status: "PENDING",
              locationTaskId: null,
            }),
            session,
          );
          if (pendingRequest) {
            throw new ApiError(
              409,
              `${targetType === "BRANCH" ? "Branch" : "ATM"} already has a pending location request`,
            );
          }
          validated.push({ taskInput, target, targetType, employee });
        } catch (error) {
          if (isTransientTransactionError(error)) throw error;
          errors.push({
            index,
            targetType: taskInput.targetType ?? (taskInput.branchId ? "BRANCH" : "ATM"),
            atmId: taskInput.atmId,
            branchId: taskInput.branchId,
            employeeId: taskInput.employeeId,
            statusCode: error.statusCode ?? 500,
            message: error.message,
          });
        }
      }
      if (errors.length) {
        throw new ApiError(400, "Bulk location task validation failed", errors);
      }

      const created = [];
      for (const { taskInput, target, targetType, employee } of validated) {
        const [task] = await ATMLocationTask.create(
          [
            {
              ...getLocationTargetFields(targetType, target._id),
              assignedEmployeeId: employee._id,
              taskType: taskInput.taskType,
              status: "ASSIGNED",
              active: true,
              createdBy: adminId,
              correctionReason: taskInput.correctionReason ?? null,
              assignmentHistory: [
                {
                  previousEmployeeId: null,
                  newEmployeeId: employee._id,
                  actedBy: adminId,
                  assignedAt: new Date(),
                  reason: taskInput.assignmentReason ?? null,
                },
              ],
            },
          ],
          { session },
        );
        created.push(asTaskResult(task));
      }
      return created;
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new ApiError(
        409,
        "One or more targets already have an active location task",
      );
    }
    throw error;
  }
};

export const listATMLocationTasks = async ({
  page,
  limit,
  status,
  taskType,
  targetType,
  atmId,
  branchId,
  assignedEmployeeId,
}) => {
  const filter = {
    ...(status ? { status } : {}),
    ...(taskType ? { taskType } : {}),
    ...(targetType === "ATM"
      ? { $or: [{ targetType: "ATM" }, { targetType: { $exists: false } }] }
      : targetType
        ? { targetType }
        : {}),
    ...(atmId ? { atmId } : {}),
    ...(branchId ? { branchId } : {}),
    ...(assignedEmployeeId ? { assignedEmployeeId } : {}),
  };
  const skip = (page - 1) * limit;
  const [tasks, total] = await Promise.all([
    ATMLocationTask.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate("atmId", "atmId clientAtmId locationName address locationConfigured location bankId districtId regionId")
      .populate("branchId", "branchCode branchName address city locationConfigured location bankId districtId regionId geographyStatus")
      .populate("atmId.bankId", "bankName")
      .populate("atmId.districtId", "districtName")
      .populate("atmId.regionId", "name")
      .populate("branchId.bankId", "bankName")
      .populate("branchId.districtId", "districtName")
      .populate("branchId.regionId", "name")
      .populate("assignedEmployeeId", "employeeCode userId")
      .populate("createdBy", "firstName lastName userType")
      .populate("locationRequestId"),
    ATMLocationTask.countDocuments(filter),
  ]);
  return {
    tasks: tasks.map(asTaskResult),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
};

export const listMyATMLocationTasks = async ({ userId, ...options }) => {
  const employee = await Employee.findOne({ userId, status: "active" });
  if (!employee) throw new ApiError(403, "Active employee record not found");
  return listATMLocationTasks({
    ...options,
    assignedEmployeeId: employee._id,
  });
};

export const startATMLocationTask = async ({ taskId, employeeUserId }) => {
  const employee = await Employee.findOne({
    userId: employeeUserId,
    status: "active",
  });
  if (!employee) throw new ApiError(403, "Active employee record not found");
  const task = await ATMLocationTask.findOneAndUpdate(
    {
      _id: taskId,
      assignedEmployeeId: employee._id,
      active: true,
      status: "ASSIGNED",
    },
    { $set: { status: "IN_PROGRESS" } },
    { new: true, runValidators: true },
  );
  if (!task) {
    throw new ApiError(
      409,
      "Location task is unavailable, already started, or not assigned to you",
    );
  }
  return asTaskResult(task);
};

export const holdATMLocationTask = async ({ taskId, employeeUserId }) => {
  const employee = await Employee.findOne({
    userId: employeeUserId,
    status: "active",
  });
  if (!employee) throw new ApiError(403, "Active employee record not found");
  const heldAt = new Date();
  const task = await ATMLocationTask.findOneAndUpdate(
    {
      _id: taskId,
      assignedEmployeeId: employee._id,
      active: true,
      status: "IN_PROGRESS",
      locationRequestId: null,
    },
    {
      $set: {
        status: "ON_HOLD",
        heldAt,
        heldBy: employeeUserId,
        updatedBy: employeeUserId,
      },
    },
    { new: true, runValidators: true },
  );
  if (!task) {
    throw new ApiError(
      409,
      "Location task cannot be held because it is unavailable, has a submitted proposal, or is not assigned to you",
    );
  }
  return asTaskResult(task);
};

export const resumeATMLocationTask = async ({ taskId, employeeUserId }) => {
  const employee = await Employee.findOne({
    userId: employeeUserId,
    status: "active",
  });
  if (!employee) throw new ApiError(403, "Active employee record not found");
  const resumedAt = new Date();
  const task = await ATMLocationTask.findOneAndUpdate(
    {
      _id: taskId,
      assignedEmployeeId: employee._id,
      active: true,
      status: "ON_HOLD",
      locationRequestId: null,
    },
    {
      $set: {
        status: "IN_PROGRESS",
        resumedAt,
        resumedBy: employeeUserId,
        updatedBy: employeeUserId,
      },
    },
    { new: true, runValidators: true },
  );
  if (!task) {
    throw new ApiError(
      409,
      "Location task cannot be resumed because it is unavailable, has a submitted proposal, or is not assigned to you",
    );
  }
  return asTaskResult(task);
};

export const reassignATMLocationTask = async ({
  taskId,
  employeeId,
  adminId,
  reason,
}) => {
  const employee = await loadEligibleEmployee(employeeId, null);
  const current = await ATMLocationTask.findOne({
    _id: taskId,
    active: true,
    status: { $in: ["ASSIGNED", "IN_PROGRESS", "ON_HOLD"] },
  });
  if (!current) {
    throw new ApiError(409, "Location task is not eligible for reassignment");
  }
  if (String(current.assignedEmployeeId) === String(employee._id)) {
    throw new ApiError(
      400,
      "Employee is already assigned to this location task",
    );
  }
  const assignedAt = new Date();
  const task = await ATMLocationTask.findOneAndUpdate(
    {
      _id: taskId,
      assignedEmployeeId: current.assignedEmployeeId,
      active: true,
      status: { $in: ["ASSIGNED", "IN_PROGRESS", "ON_HOLD"] },
    },
    {
      $set: {
        assignedEmployeeId: employee._id,
        status: "ASSIGNED",
        updatedBy: adminId,
      },
      $push: {
        assignmentHistory: {
          previousEmployeeId: current.assignedEmployeeId,
          newEmployeeId: employee._id,
          actedBy: adminId,
          assignedAt,
          reason: reason ?? null,
        },
      },
    },
    { new: true, runValidators: true },
  );
  if (!task) {
    throw new ApiError(409, "Location task changed before reassignment");
  }
  return asTaskResult(task);
};

export const reopenRejectedATMLocationTask = async ({
  taskId,
  employeeId,
  adminId,
  reason,
}) => {
  const employee = await loadEligibleEmployee(employeeId, null);
  const existing = await ATMLocationTask.findOne({
    _id: taskId,
    active: true,
    status: "REJECTED",
  });
  if (!existing) throw new ApiError(409, "Location task is not rejected");
  const reopenedAt = new Date();
  const task = await ATMLocationTask.findOneAndUpdate(
    { _id: taskId, active: true, status: "REJECTED" },
    {
      $set: {
        assignedEmployeeId: employee._id,
        status: "ASSIGNED",
        locationRequestId: null,
        updatedBy: adminId,
      },
      $push: {
        assignmentHistory: {
          previousEmployeeId: existing.assignedEmployeeId,
          newEmployeeId: employee._id,
          actedBy: adminId,
          assignedAt: reopenedAt,
          reason,
        },
      },
    },
    { new: true, runValidators: true },
  );
  if (!task) throw new ApiError(409, "Location task changed before reopening");
  return asTaskResult(task);
};

export const cancelATMLocationTask = async ({
  taskId,
  adminId,
  reason,
}) => {
  const cancelledAt = new Date();
  const task = await ATMLocationTask.findOneAndUpdate(
    {
      _id: taskId,
      active: true,
      status: { $in: ["ASSIGNED", "IN_PROGRESS", "ON_HOLD", "REJECTED"] },
    },
    {
      $set: {
        active: false,
        status: "CANCELLED",
        cancelledAt,
        cancelledBy: adminId,
        cancellationReason: reason,
        updatedBy: adminId,
      },
    },
    { new: true, runValidators: true },
  );
  if (!task) {
    throw new ApiError(
      409,
      "Location task cannot be cancelled while it is pending review or inactive",
    );
  }
  return asTaskResult(task);
};

export const taskRequestSubmissionFilter = ({
  taskId,
  targetType = "ATM",
  atmId,
  branchId,
  employeeId,
}) => ({
  _id: taskId,
  ...(targetType === "BRANCH" ? { targetType: "BRANCH", branchId } : { atmId }),
  assignedEmployeeId: employeeId,
  active: true,
  status: "IN_PROGRESS",
});
