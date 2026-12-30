import ApiResponse from "../../utils/ApiResponse.js";
import asyncHandler from "../../utils/asyncHandler.js";
import ApiError from "../../utils/ApiError.js";
import { appendAccountSecurityAuditEvent } from "./accountSecurityAudit.service.js";
import {
  completeAccountSetup,
  createAccountInvitation,
  getAccountInvitationStatus,
  listAccountInvitations,
  requestAccountVerificationOtp,
  resendAccountInvitation,
  revokeAccountInvitation,
  validateAccountInvitation,
  verifyAccountInvitationOtp,
} from "./accountInvitation.service.js";

const runInvitationOperation = async (operation) => {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error?.code === 11000) {
      throw new ApiError(409, "Account invitation cannot be completed");
    }
    throw new ApiError(500, "Account invitation could not be processed");
  }
};

export const auditUnauthorizedInvitationAttempt = asyncHandler(
  async (req, res, next) => {
    if (["admin", "superAdmin"].includes(req.user?.userType)) {
      return next();
    }
    if (req.user?._id) {
      const attemptedRole = ["admin", "employee"].includes(req.body?.role)
        ? req.body.role
        : "unknown";
      await runInvitationOperation(() =>
        appendAccountSecurityAuditEvent({
          actorId: req.user._id,
          eventType: "unauthorized_invitation_attempt",
          metadata: { attemptedRole },
        }),
      );
    }
    throw new ApiError(
      403,
      "You do not have permission to create account invitations",
    );
  },
);

export const createInvitation = asyncHandler(async (req, res) => {
  const invitation = await runInvitationOperation(() =>
    createAccountInvitation({
      actor: req.user,
      body: req.body,
    }),
  );
  return res
    .status(201)
    .json(new ApiResponse(201, { invitation }, "Invitation created"));
});

export const listInvitations = asyncHandler(async (req, res) => {
  const data = await runInvitationOperation(() =>
    listAccountInvitations({
      actor: req.user,
      ...req.validatedQuery,
    }),
  );
  return res
    .status(200)
    .json(new ApiResponse(200, data, "Invitations retrieved"));
});

export const getInvitationStatus = asyncHandler(async (req, res) => {
  const invitation = await runInvitationOperation(() =>
    getAccountInvitationStatus({
      actor: req.user,
      id: req.validatedParams.id,
    }),
  );
  return res
    .status(200)
    .json(new ApiResponse(200, { invitation }, "Invitation retrieved"));
});

export const resendInvitation = asyncHandler(async (req, res) => {
  const invitation = await runInvitationOperation(() =>
    resendAccountInvitation({
      actor: req.user,
      id: req.validatedParams.id,
    }),
  );
  return res
    .status(200)
    .json(new ApiResponse(200, { invitation }, "Invitation email processed"));
});

export const revokeInvitation = asyncHandler(async (req, res) => {
  const invitation = await runInvitationOperation(() =>
    revokeAccountInvitation({
      actor: req.user,
      id: req.validatedParams.id,
    }),
  );
  return res
    .status(200)
    .json(new ApiResponse(200, { invitation }, "Invitation revoked"));
});

export const validateInvitation = asyncHandler(async (req, res) => {
  const invitation = await runInvitationOperation(() =>
    validateAccountInvitation(req.body.token),
  );
  return res
    .status(200)
    .json(new ApiResponse(200, { invitation }, "Invitation is valid"));
});

export const requestVerificationOtp = asyncHandler(async (req, res) => {
  await runInvitationOperation(() =>
    requestAccountVerificationOtp(req.body.token),
  );
  return res.status(202).json(
    new ApiResponse(
      202,
      { accepted: true },
      "If the invitation is valid, a verification code will be sent",
    ),
  );
});

export const verifyInvitationOtp = asyncHandler(async (req, res) => {
  const authorization = await runInvitationOperation(() =>
    verifyAccountInvitationOtp(req.body.token, req.body.code),
  );
  return res
    .status(200)
    .json(
      new ApiResponse(200, { setupAuthorization: authorization }, "Email verified"),
    );
});

export const finishAccountSetup = asyncHandler(async (req, res) => {
  const account = await runInvitationOperation(() =>
    completeAccountSetup({
      authorization: req.body.authorization,
      password: req.body.password,
    }),
  );
  return res
    .status(201)
    .json(new ApiResponse(201, { account }, "Account setup completed"));
});
