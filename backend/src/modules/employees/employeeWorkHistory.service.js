import mongoose from "mongoose";
import ATM from "../atms/atm.model.js";
import Employee from "./employee.model.js";
import CleaningRecord from "../cleaningRecords/cleaningRecord.model.js";
import Job from "../jobs/jobs.model.js";
import JobHistory from "../jobs/jobHistory.model.js";
import ApiError from "../../utils/ApiError.js";
import {
  getBusinessDayEnd,
  getBusinessDayStart,
} from "../jobs/recurringMaintenance.utils.js";

const SUCCESS_STATUSES = new Set([
  "COMPLETED",
  "VERIFIED",
  "APPROVED",
  "CLOSED",
]);

const idString = (value) => String(value?._id ?? value ?? "");
const inRange = (value, start, end) =>
  value && new Date(value) >= start && new Date(value) < end;

const isEmployeeHistoryEvent = (event, userId) => {
  const details = event.details ?? {};
  return (
    idString(event.performedBy) === userId ||
    idString(details.assignedTo) === userId ||
    idString(details.fromEmployee) === userId ||
    idString(details.toEmployee) === userId
  );
};

const historyQueryForEmployeeDate = (userId, start, end) => ({
  performedAt: { $gte: start, $lt: end },
  $or: [
    { performedBy: userId },
    { "details.assignedTo": userId },
    { "details.fromEmployee": userId },
    { "details.toEmployee": userId },
  ],
});

const statusThroughDate = (events) => {
  let status = null;
  for (const event of events) {
    if (event.toStatus) status = event.toStatus;
  }
  return status;
};

const mapJobHistory = (job, dayEvents, pastEvents, atms, dateKey, start, end) => {
  const targetType = job.targetType ?? (job.atmId ? "ATM" : "BRANCH");
  const atm = targetType === "ATM" ? atms.get(idString(job.atmId)) : null;
  const inDayEvents = dayEvents.filter(
    (event) => idString(event.jobId) === idString(job._id),
  );
  const history = pastEvents.filter(
    (event) => idString(event.jobId) === idString(job._id),
  );
  let status = statusThroughDate(history);

  const startEvent = inDayEvents.find(
    (event) => event.toStatus === "IN_PROGRESS",
  );
  const completionEvent = [...inDayEvents]
    .reverse()
    .find((event) => SUCCESS_STATUSES.has(event.toStatus));
  const startedAt =
    startEvent?.performedAt ??
    (inRange(job.startedAt, start, end) ? job.startedAt : null);
  const completedAt =
    completionEvent?.performedAt ??
    (inRange(job.completedAt, start, end) ? job.completedAt : null);

  if (!status && completedAt) status = "COMPLETED";
  if (!status && startedAt) status = "IN_PROGRESS";
  if (!status && inRange(job.assignedAt, start, end)) status = "ASSIGNED";

  return {
    _id: String(job._id),
    jobId: job.jobId,
    title: job.title,
    targetType,
    targetId:
      targetType === "ATM"
        ? atm?.atmId ?? null
        : job.branchSnapshot?.branchCode ?? null,
    clientAtmId: atm?.clientAtmId ?? null,
    locationName:
      targetType === "ATM"
        ? atm?.locationName ?? null
        : job.branchSnapshot?.branchName ?? null,
    natureOfWork: job.workType ?? null,
    status: status ?? "NOT_RECORDED",
    startedAt: startedAt ? new Date(startedAt).toISOString() : null,
    completedAt: completedAt ? new Date(completedAt).toISOString() : null,
    activityDate: dateKey,
  };
};

const getJobHistoryForDate = async ({
  employeeUserId,
  dateKey,
  start,
  end,
  page,
  limit,
}) => {
  const dayEvents = await JobHistory.find(
    historyQueryForEmployeeDate(employeeUserId, start, end),
  )
    .select("jobId action fromStatus toStatus performedBy performedAt details")
    .sort({ performedAt: 1, _id: 1 })
    .lean();
  const selectedEmployeeEvents = dayEvents.filter((event) =>
    isEmployeeHistoryEvent(event, employeeUserId),
  );
  const historyJobIds = [
    ...new Set(selectedEmployeeEvents.map((event) => idString(event.jobId))),
  ];

  const directAssignedJobs = await Job.find({
    assignedEmployeeId: employeeUserId,
    isDeleted: false,
    "recurringMaintenance.source": { $ne: "RECURRING" },
    $or: [
      { assignedAt: { $gte: start, $lt: end } },
      { acceptedAt: { $gte: start, $lt: end } },
      { startedAt: { $gte: start, $lt: end } },
      { completedAt: { $gte: start, $lt: end } },
      { verifiedAt: { $gte: start, $lt: end } },
      { approvedAt: { $gte: start, $lt: end } },
      { closedAt: { $gte: start, $lt: end } },
      { rejectedAt: { $gte: start, $lt: end } },
      { cancelledAt: { $gte: start, $lt: end } },
    ],
  })
    .select("_id")
    .lean();
  const jobIds = [
    ...new Set([
      ...historyJobIds,
      ...directAssignedJobs.map((job) => idString(job._id)),
    ]),
  ];
  if (!jobIds.length) {
    return {
      items: [],
      pagination: { page, limit, total: 0, totalPages: 0 },
    };
  }

  const jobs = await Job.find({
    _id: { $in: jobIds },
    isDeleted: false,
    "recurringMaintenance.source": { $ne: "RECURRING" },
  })
    .select(
      "jobId title targetType atmId branchSnapshot workType assignedAt startedAt completedAt",
    )
    .sort({ createdAt: -1, _id: -1 })
    .lean();
  const jobObjectIds = jobs.map(({ _id }) => _id);
  const [pastEvents, atms] = await Promise.all([
    JobHistory.find({
      jobId: { $in: jobObjectIds },
      performedAt: { $lt: end },
    })
      .select("jobId toStatus performedAt")
      .sort({ performedAt: 1, _id: 1 })
      .lean(),
    ATM.find({
      _id: {
        $in: jobs
          .filter((job) => (job.targetType ?? (job.atmId ? "ATM" : "BRANCH")) === "ATM")
          .map((job) => job.atmId)
          .filter(Boolean),
      },
    })
      .select("atmId clientAtmId locationName")
      .lean(),
  ]);
  const atmById = new Map(atms.map((atm) => [idString(atm._id), atm]));
  const items = jobs.map((job) =>
    mapJobHistory(job, selectedEmployeeEvents, pastEvents, atmById, dateKey, start, end),
  );
  const offset = (page - 1) * limit;
  return {
    items: items.slice(offset, offset + limit),
    pagination: {
      page,
      limit,
      total: items.length,
      totalPages: Math.ceil(items.length / limit),
    },
  };
};

const recurringTypes = new Set(["DAILY_CLEANING", "WEEKLY_MOPPING"]);

const getRecurringHistoryForDate = async ({
  employeeId,
  employeeUserId,
  dateKey,
  start,
  end,
  page,
  limit,
}) => {
  const dayEvents = await JobHistory.find(
    historyQueryForEmployeeDate(employeeUserId, start, end),
  )
    .select("jobId action toStatus performedBy performedAt details")
    .sort({ performedAt: 1, _id: 1 })
    .lean();
  const employeeEvents = dayEvents.filter((event) =>
    isEmployeeHistoryEvent(event, employeeUserId),
  );
  const eventJobIds = [
    ...new Set(employeeEvents.map((event) => idString(event.jobId))),
  ].filter((id) => mongoose.isValidObjectId(id));

  const [scheduledJobs, employeeCleaningRecords] = await Promise.all([
    Job.find({
      "recurringMaintenance.source": "RECURRING",
      "recurringMaintenance.maintenanceType": {
        $in: [...recurringTypes],
      },
      "recurringMaintenance.scheduledDate": { $gte: start, $lt: end },
      isDeleted: false,
      $or: [
        { assignedEmployeeId: employeeUserId },
        ...(eventJobIds.length ? [{ _id: { $in: eventJobIds } }] : []),
      ],
    })
      .select(
        "_id jobId status assignedEmployeeId recurringMaintenance atmId completedAt",
      )
      .lean(),
    CleaningRecord.find({
      cleaningDate: dateKey,
      $or: [
        { responsibleEmployeeId: employeeId },
        { actualCleanerEmployeeId: employeeId },
        { submittedBy: employeeUserId },
      ],
    })
      .select(
        "recurringJobId occurrenceKey atmId responsibleEmployeeId actualCleanerType actualCleanerEmployeeId outsourcedCleanerName cleaningDate submittedAt validityStatus",
      )
      .lean(),
  ]);

  const jobsById = new Map(
    scheduledJobs.map((job) => [idString(job._id), job]),
  );
  const actualJobIds = employeeCleaningRecords
    .map((record) => record.recurringJobId)
    .filter(Boolean);
  if (actualJobIds.length) {
    const linkedJobs = await Job.find({
      _id: { $in: actualJobIds },
      "recurringMaintenance.source": "RECURRING",
      "recurringMaintenance.maintenanceType": { $in: [...recurringTypes] },
      isDeleted: false,
    })
      .select(
        "_id jobId status assignedEmployeeId recurringMaintenance atmId completedAt",
      )
      .lean();
    for (const job of linkedJobs) jobsById.set(idString(job._id), job);
  }

  const jobIds = [...jobsById.values()].map(({ _id }) => _id);
  const [jobEvents, allCleaningRecords] = await Promise.all([
    jobIds.length
      ? JobHistory.find({ jobId: { $in: jobIds }, performedAt: { $lt: end } })
          .select("jobId toStatus performedAt")
          .sort({ performedAt: 1, _id: 1 })
          .lean()
      : [],
    jobIds.length
      ? CleaningRecord.find({ recurringJobId: { $in: jobIds } })
          .select(
            "recurringJobId occurrenceKey actualCleanerType actualCleanerEmployeeId outsourcedCleanerName cleaningDate submittedAt validityStatus",
          )
          .lean()
      : [],
  ]);
  const recordsByJobId = new Map(
    allCleaningRecords.map((record) => [idString(record.recurringJobId), record]),
  );
  for (const record of employeeCleaningRecords) {
    recordsByJobId.set(idString(record.recurringJobId), record);
  }

  const allATMIds = [
    ...new Set(
      [...jobsById.values(), ...employeeCleaningRecords].map((item) =>
        idString(item.atmId ?? item.atm),
      ),
    ),
  ].filter((id) => mongoose.isValidObjectId(id));
  const atms = allATMIds.length
    ? await ATM.find({ _id: { $in: allATMIds } })
        .select("atmId clientAtmId locationName")
        .lean()
    : [];
  const atmById = new Map(atms.map((atm) => [idString(atm._id), atm]));
  const eventByJobId = new Map();
  for (const event of jobEvents) {
    const key = idString(event.jobId);
    eventByJobId.set(key, [...(eventByJobId.get(key) ?? []), event]);
  }
  const dayEventsByJobId = new Map();
  for (const event of employeeEvents) {
    const key = idString(event.jobId);
    dayEventsByJobId.set(key, [...(dayEventsByJobId.get(key) ?? []), event]);
  }

  const rowsByOccurrence = new Map();
  for (const job of jobsById.values()) {
    const key =
      job.recurringMaintenance?.occurrenceKey ?? idString(job._id);
    const record = recordsByJobId.get(idString(job._id));
    const events = eventByJobId.get(idString(job._id)) ?? [];
    const selectedDayEvents = dayEventsByJobId.get(idString(job._id)) ?? [];
    let status = statusThroughDate(events);
    if (record?.cleaningDate === dateKey && record.validityStatus === "VALID") {
      status = "COMPLETED";
    } else if (record?.cleaningDate === dateKey && record.validityStatus === "VOID") {
      status = "VOID";
    }

    const atm = atmById.get(idString(job.atmId));
    const recordedCompletion = selectedDayEvents
      .filter((event) => SUCCESS_STATUSES.has(event.toStatus))
      .at(-1)?.performedAt;
    const actualOnSelectedDate = record?.cleaningDate === dateKey;
    const row = {
      _id: key,
      planId: idString(job.recurringMaintenance?.planId) || null,
      occurrenceKey: key,
      maintenanceType: job.recurringMaintenance?.maintenanceType,
      atmId: atm?.atmId ?? null,
      clientAtmId: atm?.clientAtmId ?? null,
      locationName: atm?.locationName ?? null,
      scheduledDate: job.recurringMaintenance?.scheduledDate
        ? new Date(job.recurringMaintenance.scheduledDate).toISOString()
        : null,
      actualCleaningDate: actualOnSelectedDate ? record.cleaningDate : null,
      recordedAt:
        actualOnSelectedDate && record.submittedAt
          ? new Date(record.submittedAt).toISOString()
          : recordedCompletion
            ? new Date(recordedCompletion).toISOString()
            : null,
      status: status ?? "NOT_RECORDED",
      cleanerType: actualOnSelectedDate ? record.actualCleanerType ?? null : null,
      outsourcedCleanerName:
        actualOnSelectedDate && record.actualCleanerType === "OUTSOURCED"
          ? record.outsourcedCleanerName ?? null
          : null,
      detailPath: rowPlanPath(job.recurringMaintenance?.planId),
    };
    rowsByOccurrence.set(key, row);
  }

  const rows = [...rowsByOccurrence.values()].sort((first, second) =>
    String(second.scheduledDate ?? "").localeCompare(
      String(first.scheduledDate ?? ""),
    ),
  );
  const offset = (page - 1) * limit;
  return {
    items: rows.slice(offset, offset + limit),
    pagination: {
      page,
      limit,
      total: rows.length,
      totalPages: Math.ceil(rows.length / limit),
    },
  };
};

function rowPlanPath(planId) {
  return mongoose.isValidObjectId(planId)
    ? `/admin/recurring-maintenance/${planId}`
    : null;
}

export const getEmployeeWorkHistory = async ({
  employeeId,
  date,
  category,
  page,
  limit,
}) => {
  const employee = await Employee.findById(employeeId)
    .select("_id userId")
    .lean();
  if (!employee) throw new ApiError(404, "Employee not found");
  if (!employee.userId) throw new ApiError(404, "Employee account not found");

  const start = getBusinessDayStart(date);
  const end = getBusinessDayEnd(date);
  const results =
    category === "jobs"
      ? await getJobHistoryForDate({
          employeeUserId: employee.userId,
          dateKey: date,
          start,
          end: new Date(end.getTime() + 1),
          page,
          limit,
        })
      : await getRecurringHistoryForDate({
          employeeId: employee._id,
          employeeUserId: employee.userId,
          dateKey: date,
          start,
          end: new Date(end.getTime() + 1),
          page,
          limit,
        });

  return { category, date, ...results };
};
