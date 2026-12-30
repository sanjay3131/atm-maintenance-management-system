import { Router } from "express";
import {
  getCurrentUser,
  loginUser,
  logoutUser,
  refreshAccessToken,
  registerUser,
} from "./auth.controller.js";
import { verifyAccessToken } from "../../middlewares/auth.middleware.js";
import {
  loginSchema,
  refreshSchema,
  registerSchema,
  validateRequest,
} from "./auth.validation.js";
import { authorizeRoles } from "../../middlewares/role.middleware.js";
import rateLimit from "express-rate-limit";
import { createHash } from "node:crypto";
import {
  finishPasswordReset,
  requestPasswordReset,
  verifyPasswordReset,
} from "../users/passwordReset.controller.js";
import {
  passwordResetCompletionSchema,
  passwordResetOtpSchema,
  passwordResetRequestSchema,
} from "../users/passwordReset.validate.js";
import {
  finishAccountSetup,
  requestVerificationOtp,
  validateInvitation,
  verifyInvitationOtp,
} from "../users/accountInvitation.controller.js";
import {
  completeAccountSetupSchema,
  invitationTokenSchema,
  verifyInvitationOtpSchema,
} from "../users/accountInvitation.validate.js";
import { validateRequest as validateInvitationRequest } from "../../middlewares/validate.middleware.js";

const router = Router();
const accountSetupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many account setup requests. Please try again later.",
  },
});
const resetIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many password reset requests. Please try again later.",
  },
});
const resetIdentityLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const identity =
      req.body?.email ?? req.body?.completionAuthorization ?? "unknown";
    return createHash("sha256")
      .update(String(identity).trim().toLowerCase())
      .digest("hex");
  },
  message: {
    success: false,
    message: "Too many password reset requests. Please try again later.",
  },
});

router.post(
  "/register",
  validateRequest(registerSchema),
  verifyAccessToken,
  authorizeRoles("admin", "superAdmin"),
  registerUser,
);
router.post("/login", validateRequest(loginSchema), loginUser);
router.post(
  "/invitations/validate",
  accountSetupLimiter,
  validateInvitationRequest(invitationTokenSchema, "body"),
  validateInvitation,
);
router.post(
  "/invitations/otp/request",
  accountSetupLimiter,
  validateInvitationRequest(invitationTokenSchema, "body"),
  requestVerificationOtp,
);
router.post(
  "/invitations/otp/verify",
  accountSetupLimiter,
  validateInvitationRequest(verifyInvitationOtpSchema, "body"),
  verifyInvitationOtp,
);
router.post(
  "/invitations/complete",
  accountSetupLimiter,
  validateInvitationRequest(completeAccountSetupSchema, "body"),
  finishAccountSetup,
);
router.post(
  "/password-reset/request",
  resetIpLimiter,
  resetIdentityLimiter,
  validateInvitationRequest(passwordResetRequestSchema, "body"),
  requestPasswordReset,
);
router.post(
  "/password-reset/verify",
  resetIpLimiter,
  resetIdentityLimiter,
  validateInvitationRequest(passwordResetOtpSchema, "body"),
  verifyPasswordReset,
);
router.post(
  "/password-reset/complete",
  resetIpLimiter,
  resetIdentityLimiter,
  validateInvitationRequest(passwordResetCompletionSchema, "body"),
  finishPasswordReset,
);
router.post("/refresh", refreshAccessToken);
router.post("/logout", logoutUser);
router.get("/me", verifyAccessToken, getCurrentUser);

export default router;
