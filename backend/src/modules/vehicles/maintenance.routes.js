import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { authorizeRoles } from "../../middlewares/role.middleware.js";
import ApiError from "../../utils/ApiError.js";
import User from "../users/user.model.js";
import Employee from "../employees/employee.model.js";
import {
  persistNotificationsInTransaction,
  emitPersistedNotifications,
} from "../notification/notification.service.js";
import Vehicle from "./vehicle.model.js";
import Daily from "./vehicleDailyMileage.model.js";
import Usage from "./vehicleUsageSession.model.js";
import {
  resolveActiveEmployeeByUser,
  withTransaction,
  casVehicle,
} from "./vehicle.service.js";
import { toAsiaKolkataDateKey } from "./vehicle.utils.js";
import {
  defaults,
  items,
  Policy,
  Report,
  Completion,
  monday,
  applicable,
  summary,
} from "./maintenance.js";

const router = Router();
const employee = authorizeRoles("employee"),
  admin = authorizeRoles("admin", "superAdmin");
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: 5 * 1024 * 1024, fields: 16, fieldSize: 8192 },
}).single("photo");
function parse(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiError(400, "Invalid maintenance data");
  return result.data;
}
const id = z.string().regex(/^[a-f0-9]{24}$/);
const today = () => toAsiaKolkataDateKey(new Date());
const name = (e) =>
  [e.userId?.firstName, e.userId?.lastName, e.employeeCode]
    .filter(Boolean)
    .join(" ");
router.get("/mine", employee, async (req, res) => {
  const e = await resolveActiveEmployeeByUser(req.user);
  const date = today(),
    week = monday(date);
  const vehicles = await applicable(e._id, week, date);
  const submitted = Boolean(await Report.exists({ _id: e._id + "-" + week }));
  res.json({ week, submitted, ...(await summary(vehicles, week)) });
});
const fields = {
  vehicleId: id,
  week: z.iso.date(),
  notes: z.string().trim().max(1000).default(""),
};
const checklist = z.object({
  ...fields,
  km: z.coerce.number().int().nonnegative(),
  ...Object.fromEntries(
    items.map((i) => [
      i,
      z.enum([
        "Completed",
        "Pending",
        "Service required",
        "Not due",
        "Already completed",
      ]),
    ]),
  ),
});
const issue = z.object({
  ...fields,
  description: z.string().trim().min(1).max(1000),
  token: z.uuid(),
});
export function validatePhoto(file) {
  if (!file) return;
  const b = file.buffer;
  const valid = {
    "image/jpeg": b.subarray(0, 3).toString("hex") === "ffd8ff",
    "image/png": b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a",
    "image/webp":
      b.subarray(0, 4).toString() === "RIFF" &&
      b.subarray(8, 12).toString() === "WEBP",
  };
  if (!Object.hasOwn(valid, file.mimetype) || !valid[file.mimetype])
    throw new ApiError(400, "Invalid photo");
}
export function responses(rows, input) {
  return rows.map(({ item, done, remaining }) => {
    const response = input[item];
    if (
      (response === "Not due" && !(remaining > 0)) ||
      (response === "Already completed" && !done) ||
      (response === "Completed" && done)
    )
      throw new ApiError(
        409,
        "Maintenance changed. Refresh and check answers.",
      );
    return { item, response };
  });
}
for (const kind of ["checklist", "issue"]) {
  router.post(
    "/" + kind,
    employee,
    (req, res, next) =>
      upload(req, res, (error) =>
        next(
          error
            ? new ApiError(400, "Invalid upload or photo larger than 5 MB")
            : undefined,
        ),
      ),
    async (req, res) => {
      const isIssue = kind === "issue";
      const input = parse(isIssue ? issue : checklist, req.body);
      validatePhoto(req.file);
      try {
        const notifications = await withTransaction(async (session) => {
          const e = await resolveActiveEmployeeByUser(req.user, session);
          const date = today(),
            week = monday(date);
          if (input.week !== week)
            throw new ApiError(409, "Week changed. Refresh and retry.");
          const key = e._id + "-" + (isIssue ? input.token : week);
          if (await Report.exists({ _id: key }).session(session))
            throw new ApiError(409, "Already submitted");
          const v = (await applicable(e._id, week, date, session)).find(
            (v) => String(v._id) === input.vehicleId,
          );
          if (!v) throw new ApiError(403, "Vehicle unavailable");
          const km = v.currentOdometerKm;
          const report = {
            _id: key,
            kind,
            week,
            date,
            km,
            vehicleId: v._id,
            employeeId: e._id,
            reporter: name(e),
            notes: input.notes,
            photo: req.file?.buffer,
            mime: req.file?.mimetype,
          };
          if (!isIssue) {
            if (input.km !== km)
              throw new ApiError(409, "Reading changed. Refresh and retry.");
            const rows = (await summary([v], week, session)).vehicles[0].items;
            const answers = responses(rows, input);
            const completed = answers.filter((a) => a.response === "Completed");
            if (req.file && !completed.length)
              throw new ApiError(400, "Select completed work for this bill");
            if (completed.length) {
              await casVehicle(v, v.serviceStateRevision ?? 0, session);
              await Completion.insertMany(
                completed.map(({ item }) => ({
                  _id: v._id + "-" + week + "-" + item,
                  vehicleId: v._id,
                  item,
                  week,
                  date,
                  km,
                  reportId: key,
                })),
                { session },
              );
            }
            await Report.create([{ ...report, answers }], { session });
            return [];
          }
          await Report.create(
            [{ ...report, description: input.description, status: "Open" }],
            { session },
          );
          const admins = await User.find(
            { userType: { $in: ["admin", "superAdmin"] }, status: "active" },
            "_id",
          ).session(session);
          return persistNotificationsInTransaction({
            session,
            notifications: admins.map((a) => ({
              userId: a._id,
              type: "system",
              title: "Vehicle issue · " + v.registrationNumber,
              message: input.description,
              data: { vehicleId: v._id, issueId: key },
              dedupeKey: "vehicle-issue:" + key,
            })),
          });
        });
        emitPersistedNotifications(notifications);
        res.sendStatus(201);
      } catch (error) {
        if (error.code === 11000)
          throw new ApiError(409, "Already recorded. Refresh and retry.");
        throw error;
      }
    },
  );
}
router.patch("/policy", admin, async (req, res) => {
  const intervals = parse(
    z.object(
      Object.fromEntries(
        Object.keys(defaults).map((k) => [
          k,
          z.number().int().positive().max(10000000).nullable(),
        ]),
      ),
    ),
    req.body,
  );
  await Policy.updateOne(
    { _id: "fleet" },
    { $set: { intervals } },
    { upsert: true },
  );
  res.sendStatus(204);
});
router.patch("/issues/:key", admin, async (req, res) => {
  const status = parse(
    z.enum(["Open", "In progress", "Resolved"]),
    req.body.status,
  );
  if (
    !(
      await Report.updateOne(
        { _id: req.params.key, kind: "issue" },
        { $set: { status } },
      )
    ).matchedCount
  )
    throw new ApiError(404, "Issue not found");
  res.sendStatus(204);
});
router.get("/photo/:key", admin, async (req, res) => {
  const r = await Report.findById(req.params.key).select("+photo");
  if (!r?.photo) throw new ApiError(404, "Photo not found");
  res
    .set({
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    })
    .type(r.mime)
    .send(r.photo);
});
router.get("/history/:id", admin, async (req, res) => {
  const vehicleId = parse(id, req.params.id);
  const v = await Vehicle.findById(vehicleId).lean();
  if (!v) throw new ApiError(404, "Vehicle not found");
  res.json({
    ...(await summary([v], monday(today()))),
    reports: await Report.find({ vehicleId }).sort({ createdAt: -1 }).lean(),
  });
});
router.get("/dashboard", admin, async (req, res) => {
  const date = today(),
    week = monday(date);
  const vehicles = await Vehicle.find({ status: "ACTIVE" }).lean();
  const ids = vehicles.map((v) => v._id);
  const filter = {
    businessDate: { $gte: week, $lte: date },
    vehicleId: { $in: ids },
  };
  const daily = await Daily.find(
    filter,
    "segments.employeeId activeEmployeeId",
  ).lean();
  const eligible = [
    ...vehicles.map((v) => v.primaryAssignedEmployeeId),
    ...daily.flatMap((d) => [
      d.activeEmployeeId,
      ...d.segments.map((s) => s.employeeId),
    ]),
    ...(await Usage.distinct("employeeId", {
      ...filter,
      status: { $ne: "CANCELLED" },
    })),
  ].filter(Boolean);
  const submissions = await Report.find(
    { kind: "checklist", week },
    "employeeId reporter vehicleId answers",
  ).lean();
  const submitted = new Set(submissions.map((s) => String(s.employeeId)));
  const staff = await Employee.find(
    { _id: { $in: eligible }, status: "active" },
    "employeeCode userId",
  )
    .populate({
      path: "userId",
      select: "firstName lastName",
      match: { status: "active", userType: "employee" },
    })
    .lean();
  const names = new Map(
    staff.filter((e) => e.userId).map((e) => [String(e._id), name(e)]),
  );
  const result = await summary(vehicles, week);
  res.json({
    ...result,
    week,
    vehicles: result.vehicles.map((v, i) => ({
      ...v,
      primary: names.get(String(vehicles[i].primaryAssignedEmployeeId)),
    })),
    submissions,
    pending: [...names].filter(([id]) => !submitted.has(id)).map(([, n]) => n),
    issues: await Report.find({ kind: "issue", status: { $ne: "Resolved" } })
      .sort({ createdAt: -1 })
      .lean(),
  });
});
export default router;
