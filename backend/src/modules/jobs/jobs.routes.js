import { Router } from "express";
import { verifyAccessToken } from "../../middlewares/auth.middleware.js";
import { authorizeRoles } from "../../middlewares/role.middleware.js";
import { validateRequest } from "../../middlewares/validate.middleware.js";

import {
  createJobSchema,
  updateJobSchema,
  assignJobSchema,
  completeJobSchema,
  completeRecurringCleaningWithoutPhotosSchema,
  reassignJobSchema,
  verifyJobSchema,
  approveJobSchema,
  cancelJobSchema,
  jobFilterSchema,
} from "./jobs.validation.js";
import {
  createRecurringMaintenancePlanSchema,
  updateRecurringMaintenancePlanSchema,
} from "./recurringMaintenance.validation.js";
import { createJobMaterialUsageSchema } from "./jobMaterialUsage.validation.js";
import {
  additionalWorkersEntryParamsSchema,
  additionalWorkersJobParamsSchema,
  createAdditionalWorkerSchema,
  deleteAdditionalWorkerSchema,
  updateAdditionalWorkerSchema,
} from "./additionalWorkers.validation.js";
import {
  createAdditionalWorker,
  deleteAdditionalWorker,
  updateAdditionalWorker,
} from "./additionalWorkers.controller.js";
import {
  createJobMaterialUsage,
  deleteJobMaterialUsage,
  getJobMaterialUsage,
} from "./jobMaterialUsage.controller.js";
import {
  createRecurringMaintenancePlanController,
  listRecurringMaintenancePlans,
  triggerRecurringJobGeneration,
  updateRecurringMaintenancePlanController,
} from "./recurringMaintenance.controller.js";
import { getCleaningMonitoring } from "../cleaningRecords/cleaningMonitoring.controller.js";
import { getRecurringCleaningPlanCleaningHistory } from "../cleaningRecords/cleaningHistory.controller.js";
import { exportRecurringCleaningXlsx } from "../cleaningRecords/cleaningExport.controller.js";
import {
  cleaningHistoryParamsSchema,
  cleaningHistoryQuerySchema,
} from "../cleaningRecords/cleaningHistory.validation.js";
import { cleaningExportQuerySchema } from "../cleaningRecords/cleaningExport.validation.js";
import {
  createJob,
  assignJob,
  acceptJob,
  startJob,
  completeJob,
  completeRecurringCleaningJobWithoutPhotos,
  verifyJob,
  approveJob,
  closeJob,
  reassignJob,
  getAllJobs,
  getJobById,
  getMyJobs,
  getMyJobPerformance,
  getJobHistory,
  updateJob,
  deleteJob,
  holdJob,
  cancelJob,
} from "./jobs.controller.js";
import jobCostReportRouter from "../jobCostReports/jobCostReport.routes.js";

const router = Router();

router.use("/:jobId/cost-report", jobCostReportRouter);

// Recurring maintenance administration
router.get(
  "/recurring/cleaning-export.xlsx",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validateRequest(cleaningExportQuerySchema, "query"),
  exportRecurringCleaningXlsx,
);
router.get(
  "/recurring/monitoring",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  getCleaningMonitoring,
);
router.get(
  "/recurring/plans",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  listRecurringMaintenancePlans,
);
router.get(
  "/recurring/plans/:planId/cleaning-history",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validateRequest(cleaningHistoryParamsSchema, "params"),
  validateRequest(cleaningHistoryQuerySchema, "query"),
  getRecurringCleaningPlanCleaningHistory,
);
router.post(
  "/recurring/plans",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validateRequest(createRecurringMaintenancePlanSchema),
  createRecurringMaintenancePlanController,
);
router.patch(
  "/recurring/plans/:planId",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validateRequest(updateRecurringMaintenancePlanSchema),
  updateRecurringMaintenancePlanController,
);
router.post(
  "/recurring/generate",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  triggerRecurringJobGeneration,
);

// Admin routes
router.post(
  "/",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validateRequest(createJobSchema),
  createJob,
);
router.get(
  "/",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin", "employee", "customer"),
  validateRequest(jobFilterSchema, "query"),
  getAllJobs,
);
router.put(
  "/:id/assign",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validateRequest(assignJobSchema),
  assignJob,
);
router.put(
  "/:id/reassign",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validateRequest(reassignJobSchema),
  reassignJob,
);
router.put(
  "/:id/verify",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validateRequest(verifyJobSchema),
  verifyJob,
);
router.put(
  "/:id/complete-without-photos",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validateRequest(completeRecurringCleaningWithoutPhotosSchema),
  completeRecurringCleaningJobWithoutPhotos,
);
router.put(
  "/:id/approve",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validateRequest(approveJobSchema),
  approveJob,
);
router.put(
  "/:id/close",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  closeJob,
);
router.put(
  "/:id/cancel",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validateRequest(cancelJobSchema),
  cancelJob,
);
router.put(
  "/:id",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validateRequest(updateJobSchema),
  updateJob,
);
router.delete(
  "/:id",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  deleteJob,
);

// Employee routes
router.get(
  "/my-performance",
  verifyAccessToken,
  authorizeRoles("employee"),
  getMyJobPerformance,
);
router.get(
  "/my-jobs",
  verifyAccessToken,
  authorizeRoles("employee"),
  validateRequest(jobFilterSchema, "query"),
  getMyJobs,
);
router.put(
  "/:id/accept",
  verifyAccessToken,
  authorizeRoles("employee"),
  acceptJob,
);
router.put(
  "/:id/start",
  verifyAccessToken,
  authorizeRoles("employee"),
  startJob,
);
router.put(
  "/:id/complete",
  verifyAccessToken,
  authorizeRoles("employee"),
  validateRequest(completeJobSchema),
  completeJob,
);
// Admin may stop a running Job using the same reversible hold transition.
router.put(
  "/:id/hold",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin", "employee"),
  holdJob,
);

router.post(
  "/:id/material-usage",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin", "employee"),
  validateRequest(createJobMaterialUsageSchema),
  createJobMaterialUsage,
);
router.delete(
  "/:id/material-usage/:usageId",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin", "employee"),
  deleteJobMaterialUsage,
);
router.get(
  "/:id/material-usage",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin", "employee"),
  getJobMaterialUsage,
);

router.post(
  "/:id/additional-workers",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin", "employee"),
  validateRequest(additionalWorkersJobParamsSchema, "params"),
  validateRequest(createAdditionalWorkerSchema),
  createAdditionalWorker,
);
router.patch(
  "/:id/additional-workers/:workerId",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin", "employee"),
  validateRequest(additionalWorkersEntryParamsSchema, "params"),
  validateRequest(updateAdditionalWorkerSchema),
  updateAdditionalWorker,
);
router.delete(
  "/:id/additional-workers/:workerId",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin", "employee"),
  validateRequest(additionalWorkersEntryParamsSchema, "params"),
  validateRequest(deleteAdditionalWorkerSchema),
  deleteAdditionalWorker,
);

// Shared routes
router.get(
  "/:id",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin", "employee", "customer"),
  getJobById,
);
router.get(
  "/:id/history",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin", "employee", "customer"),
  getJobHistory,
);

export default router;
