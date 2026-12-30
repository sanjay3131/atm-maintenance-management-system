import express from "express";
import rateLimit from "express-rate-limit";

import {
  getAllUsers,
  getSupervisors,
  getUserById,
  updateUserById,
  //   deleteUserById,
  assignRoleToUser,
  changeUserStatus,
  createEmployeeUser,
  createUserWizard,
  createCustomerUserWizard,
  createSupervisor,
  getSupervisorManagementDetails,
  getSupervisorManagementList,
  updateSupervisor,
  updateSupervisorStatus,
} from "./user.controller.js";

import { verifyAccessToken } from "../../middlewares/auth.middleware.js";
import { authorizeRoles } from "../../middlewares/role.middleware.js";
import {
  createCustomerUserWizardSchema,
  createUserWizardSchema,
} from "./user-wizard.validate.js";
import {
  assignRoleSchema,
  changeUserStatusSchema,
  updateUserSchema,
  validateRequest,
  createEmployeeUserSchema,
  createSupervisorSchema,
  updateSupervisorSchema,
  supervisorManagementQuerySchema,
  supervisorIdParamsSchema,
  supervisorStatusSchema,
} from "./user.validate.js";
import { validateRequest as validate } from "../../middlewares/validate.middleware.js";
import { resetTargetParamsSchema } from "./passwordReset.validate.js";
import {
  createInvitation,
  auditUnauthorizedInvitationAttempt,
  getInvitationStatus,
  listInvitations,
  resendInvitation,
  revokeInvitation,
} from "./accountInvitation.controller.js";
import {
  createInvitationSchema,
  invitationIdParamsSchema,
  invitationListQuerySchema,
} from "./accountInvitation.validate.js";
import {
  approveResetRequest,
  getResetAuthorizationStatus,
  getResetRequest,
  grantResetAuthorization,
  rejectResetRequest,
  resendResetOtp,
  retryResetOtpDispatch,
  renewResetAuthorization,
  revokeResetAuthorization,
} from "./passwordReset.controller.js";
import { passwordResetRequestParamsSchema } from "./passwordReset.validate.js";

const router = express.Router();
const invitationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many invitation requests. Please try again later.",
  },
});

router.post(
  "/invitations",
  verifyAccessToken,
  auditUnauthorizedInvitationAttempt,
  authorizeRoles("admin", "superAdmin"),
  invitationLimiter,
  validateRequest(createInvitationSchema),
  createInvitation,
);
router.get(
  "/invitations",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validate(invitationListQuerySchema, "query"),
  listInvitations,
);
router.get(
  "/invitations/:id",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validate(invitationIdParamsSchema, "params"),
  getInvitationStatus,
);
router.post(
  "/invitations/:id/resend",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  invitationLimiter,
  validate(invitationIdParamsSchema, "params"),
  resendInvitation,
);
router.post(
  "/invitations/:id/revoke",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validate(invitationIdParamsSchema, "params"),
  revokeInvitation,
);

// get all users
router.get(
  "/supervisors",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  getSupervisors,
);
router.get(
  "/",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  getAllUsers,
);
// create employee user
router.post(
  "/create-employee",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validateRequest(createEmployeeUserSchema),
  createEmployeeUser,
);

router.post(
  "/wizard",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validateRequest(createUserWizardSchema),
  createUserWizard,
);
router.post(
  "/wizard/customer",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validateRequest(createCustomerUserWizardSchema),
  createCustomerUserWizard,
);

router.get(
  "/supervisor-management",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validate(supervisorManagementQuerySchema, "query"),
  getSupervisorManagementList,
);
router.post(
  "/supervisor-management",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validateRequest(createSupervisorSchema),
  createSupervisor,
);
router.get(
  "/supervisor-management/:id",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validate(supervisorIdParamsSchema, "params"),
  getSupervisorManagementDetails,
);
router.put(
  "/supervisor-management/:id",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validate(supervisorIdParamsSchema, "params"),
  validateRequest(updateSupervisorSchema),
  updateSupervisor,
);
router.patch(
  "/supervisor-management/:id/status",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  validate(supervisorIdParamsSchema, "params"),
  validateRequest(supervisorStatusSchema),
  updateSupervisorStatus,
);

router.get(
  "/:id/password-reset/requests/:requestId",
  verifyAccessToken,
  authorizeRoles("superAdmin"),
  validate(passwordResetRequestParamsSchema, "params"),
  getResetRequest,
);
router.post(
  "/:id/password-reset/requests/:requestId/approve",
  verifyAccessToken,
  authorizeRoles("superAdmin"),
  validate(passwordResetRequestParamsSchema, "params"),
  approveResetRequest,
);
router.post(
  "/:id/password-reset/requests/:requestId/reject",
  verifyAccessToken,
  authorizeRoles("superAdmin"),
  validate(passwordResetRequestParamsSchema, "params"),
  rejectResetRequest,
);
router.post(
  "/:id/password-reset/retry",
  verifyAccessToken,
  authorizeRoles("superAdmin"),
  validate(resetTargetParamsSchema, "params"),
  retryResetOtpDispatch,
);
router.post(
  "/:id/password-reset/resend",
  verifyAccessToken,
  authorizeRoles("superAdmin"),
  validate(resetTargetParamsSchema, "params"),
  resendResetOtp,
);
router.post(
  "/:id/password-reset/authorize",
  verifyAccessToken,
  authorizeRoles("superAdmin"),
  validate(resetTargetParamsSchema, "params"),
  grantResetAuthorization,
);
router.get(
  "/:id/password-reset/status",
  verifyAccessToken,
  authorizeRoles("superAdmin"),
  validate(resetTargetParamsSchema, "params"),
  getResetAuthorizationStatus,
);
router.post(
  "/:id/password-reset/renew",
  verifyAccessToken,
  authorizeRoles("superAdmin"),
  validate(resetTargetParamsSchema, "params"),
  renewResetAuthorization,
);
router.post(
  "/:id/password-reset/revoke",
  verifyAccessToken,
  authorizeRoles("superAdmin"),
  validate(resetTargetParamsSchema, "params"),
  revokeResetAuthorization,
);

// get user by id
router.get(
  "/:id",
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  getUserById,
);

// update user by id
router.put(
  "/:id",
  verifyAccessToken,
  validateRequest(updateUserSchema),
  authorizeRoles("admin", "superAdmin", "employee"),
  updateUserById,
);

// assign role to user
router.put(
  "/:id/assign-role",
  verifyAccessToken,
  validateRequest(assignRoleSchema),
  authorizeRoles("admin", "superAdmin"),
  assignRoleToUser,
);

// change user status
router.put(
  "/:id/change-status",
  verifyAccessToken,
  validateRequest(changeUserStatusSchema),
  authorizeRoles("admin", "superAdmin"),
  changeUserStatus,
);

export default router;
