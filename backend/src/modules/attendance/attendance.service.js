import { checklistRequired } from "../vehicles/maintenance.js";
import mongoose from "mongoose";
import ApiError from "../../utils/ApiError.js";
import Attendance from "./attendance.model.js";
import AttendanceCorrection from "./attendanceCorrection.model.js";
import AttendanceEntryAudit from "./attendanceEntryAudit.model.js";
import AttendanceStatusOverride from "./attendanceStatusOverride.model.js";
import AttendanceStatusOverrideAudit from "./attendanceStatusOverrideAudit.model.js";
import {
  calculateAttendanceStatus,
  resolveAttendanceStatus,
} from "./attendanceStatus.js";
import Employee from "../employees/employee.model.js";
import User from "../users/user.model.js";
import {
  attendanceDateOnlySchema,
  adminAttendanceDashboardQuerySchema,
  attendanceCorrectionSchema,
  attendanceStatusOverrideSchema,
  onBehalfCheckInSchema,
  onBehalfCheckOutSchema,
} from "./attendance.validation.js";

const ATTENDANCE_TIMEZONE = "Asia/Kolkata";
const OBJECT_ID_PATTERN = /^[a-fA-F0-9]{24}$/;
const ADMIN_ROLES = new Set(["admin", "superAdmin"]);
const ON_BEHALF_ROLES = new Set(["admin", "superAdmin", "supervisor"]);

const toId = (value) => value?._id ?? value;
const sameId = (left, right) =>
  String(toId(left) ?? "").toLowerCase() ===
  String(toId(right) ?? "").toLowerCase();

const getErrorMessage = (error) =>
  error?.issues?.map((issue) => issue.message).join("; ") ||
  "Invalid attendance input";

const requireObjectId = (value, label) => {
  if (typeof value !== "string" || !OBJECT_ID_PATTERN.test(value)) {
    throw new ApiError(400, `Invalid ${label}`);
  }
};

const requireActor = (actor, allowedRoles) => {
  if (!actor?._id || !allowedRoles.has(actor.userType)) {
    throw new ApiError(403, "You do not have permission to perform this action");
  }
};

const isDuplicateKeyError = (error) => error?.code === 11000;
const conflict = (message) => new ApiError(409, message);

const getBusinessDate = (date) => {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) {
    throw new ApiError(400, "Invalid attendance timestamp");
  }
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: ATTENDANCE_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
};

const getEmployeeDisplayName = (user) => {
  if (!user) return "Unknown employee";
  return [user.firstName, user.lastName].filter(Boolean).join(" ") ||
    "Unknown employee";
};

const getActiveEmployeeForUser = async (userId) => {
  if (!userId) throw new ApiError(401, "Authenticated User is required");
  const employee = await Employee.findOne({ userId }).populate(
    "userId",
    "userType status",
  );
  if (!employee) throw new ApiError(404, "Employee not found");
  if (
    employee.status !== "active" ||
    employee.userId?.userType !== "employee" ||
    employee.userId?.status !== "active"
  ) {
    throw new ApiError(403, "Employee and linked User must both be active");
  }
  return employee;
};

const getEmployeeForUser = async (userId) => {
  if (!userId) throw new ApiError(401, "Authenticated User is required");
  const employee = await Employee.findOne({ userId }).populate(
    "userId",
    "userType status",
  );
  if (!employee) throw new ApiError(404, "Employee not found");
  return employee;
};

const requireActiveSupervisor = (authenticatedUser) => {
  if (!authenticatedUser?._id) {
    throw new ApiError(401, "Authenticated User is required");
  }
  if (
    authenticatedUser.userType !== "supervisor" ||
    authenticatedUser.status !== "active"
  ) {
    throw new ApiError(403, "An active supervisor account is required");
  }
  return authenticatedUser._id;
};

const getActiveEmployeeById = async (employeeId) => {
  requireObjectId(employeeId, "Employee ID");
  const employee = await Employee.findById(employeeId).populate(
    "userId",
    "userType status",
  );
  if (!employee) throw new ApiError(404, "Employee not found");
  if (
    employee.status !== "active" ||
    employee.userId?.userType !== "employee" ||
    employee.userId?.status !== "active"
  ) {
    throw new ApiError(403, "Employee and linked User must both be active");
  }
  return employee;
};

const requireSupervisorScope = (employee, actor) => {
  if (
    actor.userType === "supervisor" &&
    !sameId(employee.supervisorId, actor._id)
  ) {
    throw new ApiError(403, "Employee is not under your supervision");
  }
};

const parseOptionalTimestamp = (value, schema, field, now) => {
  const parsed = schema.safeParse({ [field]: value });
  if (!parsed.success) {
    throw new ApiError(400, getErrorMessage(parsed.error));
  }
  if (value === undefined) return now;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new ApiError(400, `Invalid ${field}`);
  }
  if (date > now) {
    throw new ApiError(400, `${field} cannot be in the future`);
  }
  return date;
};

const requireHistoricalReason = (timestamps, reason, now) => {
  const isHistorical = timestamps.some(
    (timestamp) => timestamp && timestamp < now,
  );
  if (
    isHistorical &&
    (typeof reason !== "string" || reason.trim().length === 0 || reason.trim().length > 1000)
  ) {
    throw new ApiError(
      400,
      "A nonempty reason of at most 1000 characters is required for historical attendance",
    );
  }
  return typeof reason === "string" ? reason.trim() : "";
};

const translateDuplicateKey = (error, message) => {
  if (isDuplicateKeyError(error)) throw conflict(message);
  throw error;
};

const withAttendanceTransaction = async (operation) => {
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

const resolveOnBehalfEmployee = async (employeeId, actor) => {
  requireActor(actor, ON_BEHALF_ROLES);
  const employee = await getActiveEmployeeById(employeeId);
  requireSupervisorScope(employee, actor);
  return employee;
};

export const resolveEmployeeForAuthenticatedUser = getEmployeeForUser;

const buildAttendanceFilter = ({ employeeId, fromDate, toDate, openOnly }) => ({
  ...(employeeId ? { employeeId } : {}),
  ...(openOnly ? { checkOutAt: null } : {}),
  ...(fromDate || toDate
    ? {
        attendanceDate: {
          ...(fromDate ? { $gte: fromDate } : {}),
          ...(toDate ? { $lte: toDate } : {}),
        },
      }
    : {}),
});

const getAttendanceOverrides = async (records) => {
  const clauses = new Map();
  for (const record of records) {
    if (!record.employeeId || !record.attendanceDate) continue;
    const employeeId = String(toId(record.employeeId));
    const key = `${employeeId}:${record.attendanceDate}`;
    clauses.set(key, {
      employeeId: record.employeeId,
      attendanceDate: record.attendanceDate,
    });
  }
  if (clauses.size === 0) return new Map();

  const overrides = await AttendanceStatusOverride.find({
    $or: [...clauses.values()],
  }).select("employeeId attendanceDate status");
  return new Map(
    overrides.map((override) => [
      `${String(toId(override.employeeId))}:${override.attendanceDate}`,
      override,
    ]),
  );
};

const addCalculatedAttendanceStatus = (record, override, asOf) => {
  const source =
    typeof record.toObject === "function" ? record.toObject() : record;
  const { effectiveStatus, statusOrigin, workedDurationMs } =
    resolveAttendanceStatus({ record, override, asOf });
  return {
    ...source,
    effectiveStatus,
    statusOrigin,
    workedDurationMs,
  };
};

const addCalculatedStatuses = async (records, asOf) => {
  const overrides = await getAttendanceOverrides(records);
  return records.map((record) => {
    const key = record.employeeId
      ? `${String(toId(record.employeeId))}:${record.attendanceDate}`
      : "";
    return addCalculatedAttendanceStatus(record, overrides.get(key), asOf);
  });
};

const getPaginatedAttendance = async (
  filter,
  { page, limit },
  asOf = new Date(),
) => {
  const skip = (page - 1) * limit;
  const [records, total] = await Promise.all([
    Attendance.find(filter)
      .sort({ attendanceDate: -1, checkInAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit),
    Attendance.countDocuments(filter),
  ]);
  return {
    records: await addCalculatedStatuses(records, asOf),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

export const listMyAttendance = async (
  authenticatedUser,
  filters,
  asOf = new Date(),
) => {
  if (!["employee", "supervisor"].includes(authenticatedUser?.userType)) {
    throw new ApiError(403, "Only employees and supervisors can access their attendance");
  }
  if (authenticatedUser.userType === "supervisor") {
    const supervisorUserId = requireActiveSupervisor(authenticatedUser);
    return getPaginatedAttendance(
      {
        supervisorUserId,
        ...buildAttendanceFilter(filters),
      },
      filters,
      asOf,
    );
  }
  const employee = await getEmployeeForUser(authenticatedUser._id);
  return getPaginatedAttendance(
    {
      employeeId: employee._id,
      ...buildAttendanceFilter(filters),
    },
    filters,
    asOf,
  );
};

export const listAttendanceRecords = async (
  actor,
  filters,
  asOf = new Date(),
) => {
  requireActor(actor, ON_BEHALF_ROLES);
  const filter = buildAttendanceFilter(filters);
  if (actor.userType === "supervisor") {
    if (filters.employeeId) {
      requireObjectId(filters.employeeId, "Employee ID");
      const employee = await Employee.findById(filters.employeeId);
      if (!employee) throw new ApiError(404, "Employee not found");
      requireSupervisorScope(employee, actor);
      filter.employeeId = employee._id;
    } else {
      const supervisedEmployees = await Employee.find({
        supervisorId: actor._id,
      }).select("_id");
      const employeeIds = supervisedEmployees.map((employee) => employee._id);
      if (employeeIds.length === 0) {
        return {
          records: [],
          pagination: {
            page: filters.page,
            limit: filters.limit,
            total: 0,
            totalPages: 0,
          },
        };
      }
      filter.employeeId = { $in: employeeIds };
    }
  } else if (filters.employeeId) {
    requireObjectId(filters.employeeId, "Employee ID");
  }
  return getPaginatedAttendance(filter, filters, asOf);
};

export const getEmployeeAttendanceCalendar = async ({
  employeeId,
  month,
  actor,
  asOf = new Date(),
}) => {
  requireActor(actor, ADMIN_ROLES);
  requireObjectId(employeeId, "Employee ID");

  const employee = await Employee.findById(employeeId).select("_id");
  if (!employee) throw new ApiError(404, "Employee not found");

  const [year, monthNumber] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const fromDate = `${month}-01`;
  const toDate = `${month}-${String(lastDay).padStart(2, "0")}`;
  const dateRange = { $gte: fromDate, $lte: toDate };
  const [records, overrides] = await Promise.all([
    Attendance.find({ employeeId, attendanceDate: dateRange }).select(
      "attendanceDate checkInAt checkOutAt",
    ),
    AttendanceStatusOverride.find({
      employeeId,
      attendanceDate: dateRange,
    }).select("attendanceDate status"),
  ]);

  const daysByDate = new Map();
  records.forEach((record) => {
    const calculated = calculateAttendanceStatus({
      checkInAt: record.checkInAt,
      checkOutAt: record.checkOutAt,
      asOf,
    });
    daysByDate.set(record.attendanceDate, {
      attendanceDate: record.attendanceDate,
      status: calculated.calculatedStatus,
      statusOrigin: "recorded",
      checkInAt: record.checkInAt,
      checkOutAt: record.checkOutAt,
      workedDurationMs: calculated.workedDurationMs,
    });
  });
  overrides.forEach((override) => {
    const record = daysByDate.get(override.attendanceDate);
    daysByDate.set(override.attendanceDate, {
      attendanceDate: override.attendanceDate,
      status: override.status,
      statusOrigin: "admin_override",
      checkInAt: record?.checkInAt ?? null,
      checkOutAt: record?.checkOutAt ?? null,
      workedDurationMs: record?.workedDurationMs ?? null,
    });
  });

  return {
    month,
    timeZone: ATTENDANCE_TIMEZONE,
    days: [...daysByDate.values()].sort((left, right) =>
      left.attendanceDate.localeCompare(right.attendanceDate),
    ),
  };
};

export const getAdminAttendanceDashboard = async (
  actor,
  filters,
  now = new Date(),
) => {
  requireActor(actor, ADMIN_ROLES);
  const parsed = adminAttendanceDashboardQuerySchema.safeParse({
    ...filters,
    ...(typeof filters?.page === "number"
      ? { page: String(filters.page) }
      : {}),
    ...(typeof filters?.limit === "number"
      ? { limit: String(filters.limit) }
      : {}),
  });
  if (!parsed.success) {
    throw new ApiError(400, getErrorMessage(parsed.error));
  }
  const query = parsed.data;
  const date = query.date ?? getBusinessDate(now);

  const employeeProfiles = await Employee.find({ status: "active" })
    .select("employeeCode status userId")
    .populate({
      path: "userId",
      select: "firstName lastName userType status avatar.url",
    });
  const eligibleEmployees = employeeProfiles.filter((employee) => {
    const user =
      employee.userId && typeof employee.userId === "object"
        ? employee.userId
        : null;
    return user?.userType !== "supervisor";
  });
  const supervisorUsers = await User.find({ userType: "supervisor" }).select(
    "_id firstName lastName status avatar.url",
  );
  const employeeIds = eligibleEmployees.map((employee) => employee._id);
  const supervisorIds = supervisorUsers.map((supervisor) => supervisor._id);
  const [attendanceRecords, supervisorAttendanceRecords, statusOverrides] =
    await Promise.all([
      employeeIds.length
        ? Attendance.find({
            employeeId: { $in: employeeIds },
            attendanceDate: date,
          }).select(
            "employeeId attendanceDate checkInAt checkOutAt checkInSource checkOutSource checkInRecordedBy checkOutRecordedBy",
          )
        : [],
      supervisorIds.length
        ? Attendance.find({
            supervisorUserId: { $in: supervisorIds },
            attendanceDate: date,
          }).select(
            "supervisorUserId attendanceDate checkInAt checkOutAt checkInSource checkOutSource checkInRecordedBy checkOutRecordedBy",
          )
        : [],
      employeeIds.length
        ? AttendanceStatusOverride.find({
            employeeId: { $in: employeeIds },
            attendanceDate: date,
          }).select("employeeId attendanceDate status")
        : [],
    ]);

  const attendanceByEmployee = new Map(
    attendanceRecords.map((record) => [String(record.employeeId), record]),
  );
  const overrideByEmployee = new Map(
    statusOverrides.map((override) => [
      String(override.employeeId),
      override,
    ]),
  );
  const employeeRows = eligibleEmployees.map((employee) => {
      const user =
        employee.userId && typeof employee.userId === "object"
          ? employee.userId
          : null;
      const attendance = attendanceByEmployee.get(String(employee._id)) ?? null;
      const override = overrideByEmployee.get(String(employee._id)) ?? null;
      const calculated = attendance
        ? calculateAttendanceStatus({
            checkInAt: attendance.checkInAt,
            checkOutAt: attendance.checkOutAt,
            asOf: now,
          })
        : null;
      const effectiveStatus = override
        ? override.status
        : calculated?.calculatedStatus ?? "unrecorded";
      const displayName = getEmployeeDisplayName(user);
      const row = {
        employee: {
          id: String(employee._id),
          employeeCode: employee.employeeCode ?? null,
          name: displayName,
          role: "employee",
          avatarUrl: user?.avatar?.url ?? null,
          employeeStatus: employee.status ?? null,
          userStatus: user?.status ?? null,
        },
        attendance: {
          id: attendance ? String(attendance._id) : null,
          attendanceDate: date,
          actualCheckInAt: attendance?.checkInAt ?? null,
          actualCheckOutAt: attendance?.checkOutAt ?? null,
          effectiveCheckInAt: attendance?.checkInAt ?? null,
          effectiveCheckOutAt: attendance?.checkOutAt ?? null,
          effectiveStatus,
          workedDurationMs: calculated?.workedDurationMs ?? null,
          statusOrigin: override
            ? "admin_override"
            : attendance
              ? "recorded"
              : "no_record",
        },
      };
      return row;
    });

  const attendanceBySupervisor = new Map(
    supervisorAttendanceRecords.map((record) => [
      String(record.supervisorUserId),
      record,
    ]),
  );
  const supervisorRows = supervisorUsers.map((supervisor) => {
    const attendance = attendanceBySupervisor.get(String(supervisor._id)) ?? null;
    const calculated = attendance
      ? calculateAttendanceStatus({
          checkInAt: attendance.checkInAt,
          checkOutAt: attendance.checkOutAt,
          asOf: now,
        })
      : null;
    return {
      employee: {
        id: String(supervisor._id),
        employeeCode: null,
        name: getEmployeeDisplayName(supervisor),
        role: "supervisor",
        avatarUrl: supervisor.avatar?.url ?? null,
        employeeStatus: null,
        userStatus: supervisor.status ?? null,
      },
      attendance: {
        id: attendance ? String(attendance._id) : null,
        attendanceDate: date,
        actualCheckInAt: attendance?.checkInAt ?? null,
        actualCheckOutAt: attendance?.checkOutAt ?? null,
        effectiveCheckInAt: attendance?.checkInAt ?? null,
        effectiveCheckOutAt: attendance?.checkOutAt ?? null,
        effectiveStatus: calculated?.calculatedStatus ?? "unrecorded",
        workedDurationMs: calculated?.workedDurationMs ?? null,
        statusOrigin: attendance ? "recorded" : "no_record",
      },
    };
  });
  const summarize = (rows) => ({
    total: rows.length,
    present: rows.filter(
      (row) => row.attendance.effectiveStatus === "present",
    ).length,
    absent: rows.filter(
      (row) => row.attendance.effectiveStatus === "absent",
    ).length,
    incomplete: rows.filter(
      (row) => row.attendance.effectiveStatus === "incomplete",
    ).length,
    unrecorded: rows.filter(
      (row) => row.attendance.effectiveStatus === "unrecorded",
    ).length,
  });
  const summary = {
    employees: summarize(employeeRows),
    supervisors: summarize(supervisorRows),
  };

  const rows =
    query.role === "employee"
      ? employeeRows
      : query.role === "supervisor"
        ? supervisorRows
        : [...employeeRows, ...supervisorRows];
  const normalizedSearch = query.search?.toLocaleLowerCase();
  const filteredRows = rows.filter((row) => {
    const searchMatches =
      !normalizedSearch ||
      row.employee.employeeCode?.toLocaleLowerCase().includes(normalizedSearch) ||
      row.employee.name.toLocaleLowerCase().includes(normalizedSearch);
    const statusMatches =
      query.status === "all" ||
      row.attendance.effectiveStatus === query.status;
    return searchMatches && statusMatches;
  });
  const skip = (query.page - 1) * query.limit;
  const total = filteredRows.length;

  return {
    date,
    timeZone: ATTENDANCE_TIMEZONE,
    summary,
    records: filteredRows.slice(skip, skip + query.limit),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.ceil(total / query.limit),
    },
  };
};

export const getAttendanceRecord = async (
  attendanceId,
  actor,
  asOf = new Date(),
) => {
  requireActor(actor, ON_BEHALF_ROLES);
  requireObjectId(attendanceId, "Attendance ID");
  const attendance = await Attendance.findById(attendanceId);
  if (!attendance) throw new ApiError(404, "Attendance not found");

  if (actor.userType === "supervisor") {
    if (attendance.supervisorUserId) {
      if (!sameId(attendance.supervisorUserId, actor._id)) {
        throw new ApiError(404, "Attendance not found");
      }
    } else {
      const employee = await Employee.findById(attendance.employeeId);
      if (!employee) throw new ApiError(404, "Employee not found");
      requireSupervisorScope(employee, actor);
    }
  }
  const overrides = await getAttendanceOverrides([attendance]);
  const key = attendance.employeeId
    ? `${String(toId(attendance.employeeId))}:${attendance.attendanceDate}`
    : "";
  return addCalculatedAttendanceStatus(attendance, overrides.get(key), asOf);
};

export const setAttendanceStatusOverride = async ({
  employeeId,
  attendanceDate,
  status,
  reason,
  actor,
  now = new Date(),
}) => {
  requireActor(actor, ADMIN_ROLES);
  requireObjectId(employeeId, "Employee ID");
  const parsed = attendanceStatusOverrideSchema.safeParse({
    attendanceDate,
    status,
    reason,
  });
  if (!parsed.success) {
    throw new ApiError(400, getErrorMessage(parsed.error));
  }
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) {
    throw new ApiError(400, "Invalid attendance timestamp");
  }

  return withAttendanceTransaction(async (session) => {
    const employee = await Employee.findById(employeeId).session(session);
    if (!employee) throw new ApiError(404, "Employee not found");

    const filter = { employeeId: employee._id, attendanceDate };
    const [currentOverride, attendance] = await Promise.all([
      AttendanceStatusOverride.findOne(filter).session(session),
      Attendance.findOne(filter).session(session),
    ]);
    const previousStatus =
      currentOverride?.status ??
      (attendance
        ? calculateAttendanceStatus({
            checkInAt: attendance.checkInAt,
            checkOutAt: attendance.checkOutAt,
            asOf: now,
          }).calculatedStatus
        : "unrecorded");
    const previousTimestamps = attendance
      ? {
          checkInAt: attendance.checkInAt,
          checkOutAt: attendance.checkOutAt ?? null,
        }
      : null;
    const changedAt = new Date(now);

    const override = await AttendanceStatusOverride.findOneAndUpdate(
      filter,
      {
        $set: {
          status,
          changedBy: actor._id,
          changedAt,
        },
        $setOnInsert: {
          employeeId: employee._id,
          attendanceDate,
        },
      },
      { new: true, upsert: true, runValidators: true, session },
    );
    const [audit] = await AttendanceStatusOverrideAudit.create(
      [
        {
          employeeId: employee._id,
          attendanceDate,
          previousEffectiveValues: {
            status: previousStatus,
            ...(previousTimestamps ?? { checkInAt: null, checkOutAt: null }),
          },
          newEffectiveValues: {
            status,
            ...(previousTimestamps ?? { checkInAt: null, checkOutAt: null }),
          },
          actorId: actor._id,
          changedAt,
          reason: parsed.data.reason,
        },
      ],
      { session },
    );
    return { override, audit };
  });
};

export const listAttendanceStatusOverrideAudit = async ({
  employeeId,
  attendanceDate,
  actor,
  page,
  limit,
}) => {
  requireActor(actor, ADMIN_ROLES);
  requireObjectId(employeeId, "Employee ID");
  const parsedDate = attendanceDateOnlySchema.safeParse(attendanceDate);
  if (!parsedDate.success) {
    throw new ApiError(400, getErrorMessage(parsedDate.error));
  }
  const filter = { employeeId, attendanceDate: parsedDate.data };
  const skip = (page - 1) * limit;
  const [events, total] = await Promise.all([
    AttendanceStatusOverrideAudit.find(filter)
      .sort({ changedAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit),
    AttendanceStatusOverrideAudit.countDocuments(filter),
  ]);
  return {
    events,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

export const checkInForEmployee = async (authenticatedUser, now = new Date()) => {
  const employee = await getActiveEmployeeForUser(authenticatedUser?._id);
  const checkInAt = new Date(now);
  const attendanceDate = getBusinessDate(checkInAt);

  try {
    const existing = await Attendance.findOne({
      employeeId: employee._id,
      attendanceDate,
    });
    if (existing) throw conflict("Attendance already exists for this business date");
    if (await checklistRequired(employee._id, checkInAt)) throw conflict("Submit the weekly vehicle checklist before checking in");

    return await Attendance.create({
      employeeId: employee._id,
      attendanceDate,
      checkInAt,
      checkOutAt: null,
      checkInRecordedBy: authenticatedUser._id,
      checkOutRecordedBy: null,
      checkInSource: "employee",
      checkOutSource: null,
    });
  } catch (error) {
    translateDuplicateKey(
      error,
      "Attendance already exists for this business date",
    );
  }
};

const checkInForSupervisor = async (authenticatedUser, now) => {
  const supervisorUserId = requireActiveSupervisor(authenticatedUser);
  const checkInAt = new Date(now);
  const attendanceDate = getBusinessDate(checkInAt);
  const identity = { supervisorUserId };

  try {
    const openRecord = await Attendance.findOne({
      ...identity,
      checkOutAt: null,
    });
    if (openRecord) {
      throw conflict("Supervisor already has an open attendance session");
    }
    const existing = await Attendance.findOne({
      ...identity,
      attendanceDate,
    });
    if (existing) {
      throw conflict("Attendance already exists for this business date");
    }

    return await Attendance.create({
      supervisorUserId,
      attendanceDate,
      checkInAt,
      checkOutAt: null,
      checkInRecordedBy: supervisorUserId,
      checkOutRecordedBy: null,
      checkInSource: "supervisor",
      checkOutSource: null,
    });
  } catch (error) {
    translateDuplicateKey(
      error,
      "Attendance already exists for this business date",
    );
  }
};

export const checkInForAuthenticatedUser = async (
  authenticatedUser,
  now = new Date(),
) => {
  if (authenticatedUser?.userType === "employee") {
    return checkInForEmployee(authenticatedUser, now);
  }
  if (authenticatedUser?.userType === "supervisor") {
    return checkInForSupervisor(authenticatedUser, now);
  }
  throw new ApiError(403, "Only employees and supervisors can check in");
};

export const checkOutForEmployee = async (
  authenticatedUser,
  now = new Date(),
) => {
  const employee = await getEmployeeForUser(authenticatedUser?._id);
  const checkOutAt = new Date(now);
  if (!Number.isFinite(checkOutAt.getTime())) {
    throw new ApiError(400, "Invalid attendance timestamp");
  }
  const openRecords = await Attendance.find({
    employeeId: employee._id,
    checkOutAt: null,
  }).limit(2);
  if (openRecords.length === 0) {
    throw conflict("No open attendance record exists for the employee");
  }
  if (openRecords.length > 1) {
    throw conflict("Multiple open attendance records exist for the employee");
  }

  const [openRecord] = openRecords;
  const attendance = await Attendance.findOneAndUpdate(
    {
      _id: openRecord._id,
      employeeId: employee._id,
      checkOutAt: null,
      checkInAt: { $lte: checkOutAt },
    },
    {
      $set: {
        checkOutAt,
        checkOutRecordedBy: authenticatedUser._id,
        checkOutSource: "employee",
      },
    },
    { new: true, runValidators: true },
  );
  if (!attendance) {
    throw conflict("No open attendance record exists for the current business date");
  }
  return attendance;
};

const checkOutForSupervisor = async (authenticatedUser, now) => {
  const supervisorUserId = requireActiveSupervisor(authenticatedUser);
  const checkOutAt = new Date(now);
  if (!Number.isFinite(checkOutAt.getTime())) {
    throw new ApiError(400, "Invalid attendance timestamp");
  }
  const identity = { supervisorUserId };
  const openRecords = await Attendance.find({
    ...identity,
    checkOutAt: null,
  }).limit(2);
  if (openRecords.length === 0) {
    throw conflict("No open attendance record exists for the supervisor");
  }
  if (openRecords.length > 1) {
    throw conflict("Multiple open attendance records exist for the supervisor");
  }

  const [openRecord] = openRecords;
  const attendance = await Attendance.findOneAndUpdate(
    {
      _id: openRecord._id,
      ...identity,
      checkOutAt: null,
      checkInAt: { $lte: checkOutAt },
    },
    {
      $set: {
        checkOutAt,
        checkOutRecordedBy: supervisorUserId,
        checkOutSource: "supervisor",
      },
    },
    { new: true, runValidators: true },
  );
  if (!attendance) {
    throw conflict("No open attendance record exists for the supervisor");
  }
  return attendance;
};

export const checkOutForAuthenticatedUser = async (
  authenticatedUser,
  now = new Date(),
) => {
  if (authenticatedUser?.userType === "employee") {
    return checkOutForEmployee(authenticatedUser, now);
  }
  if (authenticatedUser?.userType === "supervisor") {
    return checkOutForSupervisor(authenticatedUser, now);
  }
  throw new ApiError(403, "Only employees and supervisors can check out");
};

export const recordAttendanceForEmployee = async ({
  employeeId,
  actor,
  checkInAt: requestedCheckInAt,
  checkOutAt: requestedCheckOutAt,
  reason,
  now = new Date(),
}) => {
  const employee = await resolveOnBehalfEmployee(employeeId, actor);
  const parsedCheckIn = onBehalfCheckInSchema.safeParse({
    ...(requestedCheckInAt === undefined
      ? {}
      : { checkInAt: requestedCheckInAt }),
  });
  if (!parsedCheckIn.success) {
    throw new ApiError(400, getErrorMessage(parsedCheckIn.error));
  }
  const parsedCheckOut = onBehalfCheckOutSchema.safeParse({
    ...(requestedCheckOutAt === undefined
      ? {}
      : { checkOutAt: requestedCheckOutAt }),
  });
  if (!parsedCheckOut.success) {
    throw new ApiError(400, getErrorMessage(parsedCheckOut.error));
  }

  const checkInAt = parseOptionalTimestamp(
    requestedCheckInAt,
    onBehalfCheckInSchema,
    "checkInAt",
    now,
  );
  const checkOutAt =
    requestedCheckOutAt === undefined
      ? null
      : parseOptionalTimestamp(
          requestedCheckOutAt,
          onBehalfCheckOutSchema,
          "checkOutAt",
          now,
        );
  if (checkOutAt && checkOutAt < checkInAt) {
    throw new ApiError(400, "Check-out must not be earlier than check-in");
  }
  requireHistoricalReason([checkInAt, checkOutAt], reason, now);
  const attendanceDate = getBusinessDate(checkInAt);

  try {
    return await withAttendanceTransaction(async (session) => {
      const existing = await Attendance.findOne({
        employeeId: employee._id,
        attendanceDate,
      }).session(session);
      if (existing) {
        throw conflict("Attendance already exists for this business date");
      }

      const [attendance] = await Attendance.create(
        [
          {
            employeeId: employee._id,
            attendanceDate,
            checkInAt,
            checkOutAt,
            checkInRecordedBy: actor._id,
            checkOutRecordedBy: checkOutAt ? actor._id : null,
            checkInSource: actor.userType,
            checkOutSource: checkOutAt ? actor.userType : null,
          },
        ],
        { session },
      );
      const [audit] = await AttendanceEntryAudit.create(
        [
          {
            attendanceId: attendance._id,
            employeeId: employee._id,
            actorId: actor._id,
            reason: reason?.trim() || null,
            enteredValues: {
              checkInAt,
              checkOutAt,
              attendanceDate,
            },
            recordedAt: new Date(),
          },
        ],
        { session },
      );
      return { attendance, audit };
    });
  } catch (error) {
    translateDuplicateKey(
      error,
      "Attendance already exists for this business date",
    );
  }
};

export const checkOutAttendanceForEmployee = async ({
  employeeId,
  actor,
  checkOutAt: requestedCheckOutAt,
  attendanceDate: requestedAttendanceDate,
  reason,
  now = new Date(),
}) => {
  const employee = await resolveOnBehalfEmployee(employeeId, actor);
  const checkOutAt = parseOptionalTimestamp(
    requestedCheckOutAt,
    onBehalfCheckOutSchema,
    "checkOutAt",
    now,
  );
  requireHistoricalReason([checkOutAt], reason, now);
  const parsedAttendanceDate =
    requestedAttendanceDate === undefined
      ? undefined
      : attendanceDateOnlySchema.safeParse(requestedAttendanceDate);
  if (parsedAttendanceDate && !parsedAttendanceDate.success) {
    throw new ApiError(400, getErrorMessage(parsedAttendanceDate.error));
  }
  const attendanceDate =
    parsedAttendanceDate?.data ?? getBusinessDate(checkOutAt);

  const attendance = await Attendance.findOneAndUpdate(
    {
      employeeId: employee._id,
      attendanceDate,
      checkOutAt: null,
      checkInAt: { $lte: checkOutAt },
    },
    {
      $set: {
        checkOutAt,
        checkOutRecordedBy: actor._id,
        checkOutSource: actor.userType,
      },
    },
    { new: true, runValidators: true },
  );
  if (!attendance) {
    throw conflict("No eligible open attendance record exists for this business date");
  }
  return attendance;
};

export const correctAttendance = async ({
  attendanceId,
  actor,
  reason,
  checkInAt: requestedCheckInAt,
  checkOutAt: requestedCheckOutAt,
  attendanceDate: requestedAttendanceDate,
}) => {
  requireActor(actor, ADMIN_ROLES);
  requireObjectId(attendanceId, "Attendance ID");

  const parsed = attendanceCorrectionSchema.safeParse({
    reason,
    ...(requestedCheckInAt === undefined
      ? {}
      : { checkInAt: requestedCheckInAt }),
    ...(requestedCheckOutAt === undefined
      ? {}
      : { checkOutAt: requestedCheckOutAt }),
    ...(requestedAttendanceDate === undefined
      ? {}
      : { attendanceDate: requestedAttendanceDate }),
  });
  if (!parsed.success) {
    throw new ApiError(400, getErrorMessage(parsed.error));
  }

  const revisedCheckInAt =
    requestedCheckInAt === undefined
      ? undefined
      : new Date(requestedCheckInAt);
  const revisedCheckOutAt =
    requestedCheckOutAt === undefined
      ? undefined
      : requestedCheckOutAt === null
        ? null
        : new Date(requestedCheckOutAt);

  try {
    return await withAttendanceTransaction(async (session) => {
      const current = await Attendance.findById(attendanceId).session(session);
      if (!current) throw new ApiError(404, "Attendance not found");
      if (!current.employeeId) {
        throw new ApiError(
          400,
          "Supervisor attendance cannot be corrected through employee attendance corrections",
        );
      }

      const originalValues = {
        checkInAt: new Date(current.checkInAt),
        checkOutAt: current.checkOutAt ? new Date(current.checkOutAt) : null,
        attendanceDate: current.attendanceDate,
      };
      const revisedValues = {
        checkInAt: revisedCheckInAt ?? originalValues.checkInAt,
        checkOutAt:
          revisedCheckOutAt === undefined
            ? originalValues.checkOutAt
            : revisedCheckOutAt,
        attendanceDate:
          requestedAttendanceDate ?? originalValues.attendanceDate,
      };
      if (
        revisedValues.checkOutAt &&
        revisedValues.checkOutAt < revisedValues.checkInAt
      ) {
        throw new ApiError(400, "Check-out must not be earlier than check-in");
      }

      const revisedAttendance = await Attendance.findOneAndUpdate(
        {
          _id: current._id,
          checkInAt: originalValues.checkInAt,
          checkOutAt: originalValues.checkOutAt,
          attendanceDate: originalValues.attendanceDate,
        },
        {
          $set: {
            checkInAt: revisedValues.checkInAt,
            checkOutAt: revisedValues.checkOutAt,
            attendanceDate: revisedValues.attendanceDate,
            ...(revisedValues.checkOutAt === null
              ? { checkOutRecordedBy: null, checkOutSource: null }
              : originalValues.checkOutAt === null
                ? {
                    checkOutRecordedBy: actor._id,
                    checkOutSource: actor.userType,
                  }
                : {}),
          },
        },
        { new: true, runValidators: true, session },
      );
      if (!revisedAttendance) {
        throw conflict("Attendance changed during correction; reload and retry");
      }

      try {
        const [audit] = await AttendanceCorrection.create(
          [
            {
              attendanceId: current._id,
              employeeId: current.employeeId,
              reason: parsed.data.reason,
              originalValues,
              revisedValues,
              correctedBy: actor._id,
              correctedAt: new Date(),
            },
          ],
          { session },
        );
        return { attendance: revisedAttendance, correction: audit };
      } catch (error) {
        translateDuplicateKey(error, "Attendance correction conflict");
      }
    });
  } catch (error) {
    translateDuplicateKey(error, "Attendance correction conflicts with another business-date record");
  }
};
