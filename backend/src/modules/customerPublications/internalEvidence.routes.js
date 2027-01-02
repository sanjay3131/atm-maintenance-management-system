import { Router } from "express";
import { verifyAccessToken } from "../../middlewares/auth.middleware.js";
import { authorizeRoles } from "../../middlewares/role.middleware.js";
import asyncHandler from "../../utils/asyncHandler.js";
import ApiError from "../../utils/ApiError.js";
import JobPhoto from "../jobPhotos/jobPhotos.model.js";
import AuditPhoto from "../amcPhotos/amcPhoto.model.js";
import Job from "../jobs/jobs.model.js";
import Audit from "../amc/amc.model.js";
import { requireCurrentSupervisedJob } from "../supervisor/supervisor.scope.js";
import Employee from "../employees/employee.model.js";
import { imageBytes } from "./evidenceStorage.js";
import { authenticatedEvidence } from "../../config/evidenceAsset.js";

const router = Router();
router.use(
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin", "employee", "supervisor"),
);
router.get(
  "/:kind/:id/:variant",
  asyncHandler(async (req, res) => {
    res.set({
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    const { kind, id, variant } = req.params;
    if (
      !["service", "audit"].includes(kind) ||
      !["thumbnail", "preview"].includes(variant) ||
      !/^[a-f0-9]{24}$/.test(id)
    )
      throw new ApiError(404, "Photo unavailable");
    const photo = await (kind === "service" ? JobPhoto : AuditPhoto).findById(
      id,
    );
    if (!photo || photo.isExpired || !authenticatedEvidence(photo))
      throw new ApiError(404, "Photo unavailable");
    const parent = await (kind === "service" ? Job : Audit).findById(
      kind === "service" ? photo.jobId : photo.amcId,
    );
    if (
      !parent ||
      parent.isDeleted ||
      String(parent.atmId) !== String(photo.atmId) ||
      !(kind === "service"
        ? ["before", "after"].includes(photo.photoType) &&
          parent[photo.photoType + "Photos"]?.some(
            (id) => String(id) === String(photo._id),
          )
        : parent.photos?.some((id) => String(id) === String(photo._id)))
    )
      throw new ApiError(404, "Photo unavailable");
    const role = req.user.userType;
    if (
      role === "employee" &&
      String(
        kind === "service" ? parent.assignedEmployeeId : parent.employeeId,
      ) !== String(req.user._id)
    )
      throw new ApiError(404, "Photo unavailable");
    if (role === "supervisor") {
      if (kind === "service")
        await requireCurrentSupervisedJob(parent, req.user._id);
      else if (
        !(await Employee.exists({
          supervisorId: req.user._id,
          userId: parent.employeeId,
        }))
      )
        throw new ApiError(404, "Photo unavailable");
    }
    let bytes;
    try {
      bytes = await imageBytes(photo, variant);
    } catch {
      throw new ApiError(404, "Photo unavailable");
    }
    const current = await (kind === "service" ? JobPhoto : AuditPhoto).findById(
      id,
    );
    if (
      !current ||
      current.isExpired ||
      current.assetVersion !== photo.assetVersion
    )
      throw new ApiError(404, "Photo unavailable");
    const latestParent = await (kind === "service" ? Job : Audit).findById(
      kind === "service" ? current.jobId : current.amcId,
    );
    if (
      !latestParent ||
      latestParent.isDeleted ||
      String(latestParent.atmId) !== String(current.atmId) ||
      !(kind === "service"
        ? latestParent[current.photoType + "Photos"]?.some(
            (photoId) => String(photoId) === String(current._id),
          )
        : latestParent.photos?.some(
            (photoId) => String(photoId) === String(current._id),
          )) ||
      (role === "employee" &&
        String(kind === "service" ? latestParent.assignedEmployeeId : latestParent.employeeId) !==
          String(req.user._id))
    )
      throw new ApiError(404, "Photo unavailable");
    if (role === "supervisor") {
      if (kind === "service")
        await requireCurrentSupervisedJob(latestParent, req.user._id);
      else if (!(await Employee.exists({
        supervisorId: req.user._id,
        userId: latestParent.employeeId,
      }))) throw new ApiError(404, "Photo unavailable");
    }
    res.type("image/jpeg").send(bytes);
  }),
);
export default router;
