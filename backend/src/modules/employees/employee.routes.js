import express from "express";
import {
  assignAtms,
  assignDistricts,
  createEmployee,
  getEmployeeAssignedATMs,
  getEmployeeOptions,
  getMyEmployeeProfile,
  removeEmployeeProfilePhoto,
  setEmployeeProfilePhoto,
  updateEmployee,
  viewAllEmployees,
  viewEmployeeById,
} from "./employee.controller.js";
import {
  assignATMsSchema,
  assignDistrictsSchema,
  createEmployeeSchema,
  employeeOptionsQuerySchema,
  employeeAssignedATMsQuerySchema,
  employeeWorkHistoryQuerySchema,
  employeeIdParamsSchema,
  employeeUserIdParamsSchema,
  updateEmployeeSchema,
  validateRequest,
} from "./employee.validate.js";
import { verifyAccessToken } from "../../middlewares/auth.middleware.js";
import { authorizeRoles } from "../../middlewares/role.middleware.js";
import { validateRequest as validateQuery } from "../../middlewares/validate.middleware.js";
import { upload } from "../../config/multer.js";
import { getEmployeeWorkHistory } from "./employeeWorkHistory.controller.js";

const router = express.Router();

router.put(
  "/profile-photo/:userId",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validateRequest(employeeUserIdParamsSchema, "params"),
  upload.single("photo"),
  setEmployeeProfilePhoto,
);

router.delete(
  "/profile-photo/:userId",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validateRequest(employeeUserIdParamsSchema, "params"),
  removeEmployeeProfilePhoto,
);

// create employee
router.post(
  "/create/:userId",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validateRequest(employeeUserIdParamsSchema, "params"),
  validateRequest(createEmployeeSchema),
  createEmployee,
);

// update employee
router.patch(
  "/update/:employeeId",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validateRequest(employeeIdParamsSchema, "params"),
  validateRequest(updateEmployeeSchema),
  updateEmployee,
);

// Employee self-service profile; no caller-supplied Employee ID is accepted.
router.get(
  "/me",
  verifyAccessToken,
  authorizeRoles("employee"),
  getMyEmployeeProfile,
);

router.get(
  "/options",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validateQuery(employeeOptionsQuerySchema, "query"),
  getEmployeeOptions,
);

router.get(
  "/:employeeId/atms",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validateRequest(employeeIdParamsSchema, "params"),
  validateQuery(employeeAssignedATMsQuerySchema, "query"),
  getEmployeeAssignedATMs,
);

router.get(
  "/:employeeId/work-history",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validateRequest(employeeIdParamsSchema, "params"),
  validateQuery(employeeWorkHistoryQuerySchema, "query"),
  getEmployeeWorkHistory,
);

// view employee by id
router.get(
  "/:employeeId",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  viewEmployeeById,
);

// view all employees
router.get(
  "/",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  viewAllEmployees,
);

// assign ATMs to employee
router.post(
  "/assign-atms/:employeeId",
  verifyAccessToken,
  validateRequest(assignATMsSchema),

  authorizeRoles("admin", "superAdmin"),
  assignAtms,
);

// assign districts to employee
router.post(
  "/assign-districts/:employeeId",
  verifyAccessToken,
  validateRequest(assignDistrictsSchema),
  authorizeRoles("admin", "superAdmin"),
  assignDistricts,
);

export default router;
