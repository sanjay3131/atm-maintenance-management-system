import mongoose from "mongoose";
import Vehicle from "./vehicle.model.js";
import Daily from "./vehicleDailyMileage.model.js";
import Usage from "./vehicleUsageSession.model.js";
import { toAsiaKolkataDateKey } from "./vehicle.utils.js";

export const defaults = {
  filter: 3000,
  clutch: 1000,
  brake: 1000,
  chain: 1000,
};
export const items = [
  ...Object.keys(defaults),
  "lubrication",
  "adjustment",
  "pressure",
];
const { Schema } = mongoose;
const vehicleId = {
  type: Schema.Types.ObjectId,
  ref: "Vehicle",
  required: true,
};
const employeeId = {
  type: Schema.Types.ObjectId,
  ref: "Employee",
  required: true,
};
export const Policy = mongoose.model(
  "MaintenancePolicy",
  new Schema({ _id: String, intervals: Schema.Types.Mixed }),
);
const reportSchema = new Schema(
  {
    _id: String,
    vehicleId,
    employeeId,
    reporter: String,
    week: String,
    date: String,
    km: Number,
    kind: { type: String, enum: ["checklist", "issue"], required: true },
    answers: [{ _id: false, item: String, response: String }],
    notes: String,
    description: String,
    status: String,
    photo: { type: Buffer, select: false },
    mime: String,
  },
  { timestamps: true },
);
reportSchema.index({ vehicleId: 1, createdAt: -1 });
reportSchema.index({ kind: 1, week: 1 });
export const Report = mongoose.model("MaintenanceReport", reportSchema);
// One actual service per vehicle, item and week. Reports remain independent.
export const Completion = mongoose.model(
  "MaintenanceCompletion",
  new Schema({
    _id: String,
    vehicleId,
    item: String,
    date: String,
    week: String,
    km: Number,
    reportId: String,
  }),
);
export function monday(date) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
export function upcoming(vehicle, records, intervals, week) {
  return items.map((item) => {
    const latest = records.find((r) => r.item === item);
    const weekly = !(item in defaults);
    const interval = intervals[item] ?? null;
    const conflict = !weekly && latest?.km > vehicle.currentOdometerKm;
    const next = weekly
      ? new Date(Date.parse(week) + (latest?.week === week ? 7 : 0) * 86400000)
          .toISOString()
          .slice(0, 10)
      : interval && !conflict
        ? (latest?.km ?? vehicle.initialOdometerKm) + interval
        : null;
    const remaining =
      typeof next === "number" ? next - vehicle.currentOdometerKm : null;
    const status = weekly
      ? next === week
        ? "Pending"
        : "Up to date"
      : conflict
        ? "Review required"
        : remaining === null
          ? "Not configured"
          : remaining < 0
            ? "Overdue"
            : remaining === 0
              ? "Due"
              : "Up to date";
    return {
      item,
      interval,
      last: weekly ? latest?.date : latest?.km,
      next,
      remaining,
      status,
      done: latest?.week === week,
    };
  });
}

export async function applicable(employee, week, date, session = null) {
  const range = { $gte: week, $lte: date };
  const daily = await Daily.find(
    {
      businessDate: range,
      $or: [
        { activeEmployeeId: employee },
        { "segments.employeeId": employee },
      ],
    },
    "vehicleId activeEmployeeId status businessDate",
  )
    .sort({ businessDate: -1 })
    .session(session)
    .lean();
  const usage = await Usage.find(
    { businessDate: range, employeeId: employee, status: { $ne: "CANCELLED" } },
    "vehicleId status",
  )
    .sort({ startedAt: -1 })
    .session(session)
    .lean();
  const current =
    daily.find(
      (d) =>
        d.status === "OPEN" && String(d.activeEmployeeId) === String(employee),
    ) ?? usage.find((u) => u.status === "IN_PROGRESS");
  const vehicles = await Vehicle.find({
    status: "ACTIVE",
    $or: [
      { primaryAssignedEmployeeId: employee },
      { _id: { $in: [...daily, ...usage].map((d) => d.vehicleId) } },
    ],
  })
    .session(session)
    .lean();
  const rank = (v) =>
    String(v._id) === String(current?.vehicleId)
      ? 0
      : String(v.primaryAssignedEmployeeId) === String(employee)
        ? 1
        : 2;
  return vehicles.sort((a, b) => rank(a) - rank(b));
}
export async function checklistRequired(employee, now) {
  const date = toAsiaKolkataDateKey(now),
    week = monday(date);
  if (await Report.exists({ _id: employee + "-" + week })) return false;
  return (await applicable(employee, week, date)).length > 0;
}

export async function summary(vehicles, week, session = null) {
  const intervals =
    (await Policy.findById("fleet").session(session).lean())?.intervals ??
    defaults;
  const records = await Completion.aggregate([
    {
      $match: {
        vehicleId: { $in: vehicles.map((v) => v._id) },
        week: { $lte: week },
      },
    },
    { $sort: { date: -1 } },
    {
      $group: {
        _id: { vehicle: "$vehicleId", item: "$item" },
        latest: { $first: "$$ROOT" },
      },
    },
  ]).session(session);
  const grouped = new Map();
  for (const { latest } of records) {
    const key = String(latest.vehicleId);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(latest);
  }
  return {
    intervals,
    vehicles: vehicles.map((v) => ({
      id: v._id,
      registration: v.registrationNumber,
      km: v.currentOdometerKm,
      items: upcoming(v, grouped.get(String(v._id)) ?? [], intervals, week),
    })),
  };
}
