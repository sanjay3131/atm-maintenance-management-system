import ApiError from "../../utils/ApiError.js";
import ApiResponse from "../../utils/ApiResponse.js";
import asyncHandler from "../../utils/asyncHandler.js";
import {
  completePasswordReset,
  approvePasswordResetRequest,
  getPendingPasswordResetRequest,
  getPasswordResetAuthorizationStatus,
  grantPasswordResetAuthorization,
  rejectPasswordResetRequest,
  renewPasswordResetAuthorization,
  resendPasswordResetOtp,
  retryPasswordResetOtpDispatch,
  submitPasswordResetRequest,
  revokePasswordResetAuthorization,
  verifyPasswordResetOtp,
} from "./passwordReset.service.js";

const safeOperation = async (operation) => {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error?.code === 11000) {
      throw new ApiError(409, "Password reset authorization could not be processed");
    }
    throw new ApiError(500, "Password reset request could not be processed");
  }
};

export const grantResetAuthorization = asyncHandler(async (req, res) => {
  const authorization = await safeOperation(() =>
    grantPasswordResetAuthorization({
      actor: req.user,
      targetUserId: req.validatedParams.id,
    }),
  );
  return res
    .status(201)
    .json(new ApiResponse(201, { authorization }, "Reset authorization granted"));
});

export const approveResetRequest = asyncHandler(async (req, res) => {
  const authorization = await safeOperation(() =>
    approvePasswordResetRequest({
      actor: req.user,
      targetUserId: req.validatedParams.id,
      requestId: req.validatedParams.requestId,
    }),
  );
  return res
    .status(200)
    .json(new ApiResponse(200, { authorization }, "Reset request approved"));
});

export const getResetRequest = asyncHandler(async (req, res) => {
  const request = await safeOperation(() =>
    getPendingPasswordResetRequest({
      actor: req.user,
      targetUserId: req.validatedParams.id,
      requestId: req.validatedParams.requestId,
    }),
  );
  return res
    .status(200)
    .json(new ApiResponse(200, { request }, "Reset request retrieved"));
});

export const rejectResetRequest = asyncHandler(async (req, res) => {
  const authorization = await safeOperation(() =>
    rejectPasswordResetRequest({
      actor: req.user,
      targetUserId: req.validatedParams.id,
      requestId: req.validatedParams.requestId,
    }),
  );
  return res
    .status(200)
    .json(new ApiResponse(200, { authorization }, "Reset request rejected"));
});

export const getResetAuthorizationStatus = asyncHandler(async (req, res) => {
  const status = await safeOperation(() =>
    getPasswordResetAuthorizationStatus(req.validatedParams.id),
  );
  return res
    .status(200)
    .json(new ApiResponse(200, status, "Reset authorization status retrieved"));
});

export const renewResetAuthorization = asyncHandler(async (req, res) => {
  const authorization = await safeOperation(() =>
    renewPasswordResetAuthorization({
      actor: req.user,
      targetUserId: req.validatedParams.id,
    }),
  );
  return res
    .status(200)
    .json(new ApiResponse(200, { authorization }, "Reset authorization renewed"));
});

export const revokeResetAuthorization = asyncHandler(async (req, res) => {
  const authorization = await safeOperation(() =>
    revokePasswordResetAuthorization({
      actor: req.user,
      targetUserId: req.validatedParams.id,
    }),
  );
  return res
    .status(200)
    .json(new ApiResponse(200, { authorization }, "Reset authorization revoked"));
});

export const retryResetOtpDispatch = asyncHandler(async (req, res) => {
  const authorization = await safeOperation(() =>
    retryPasswordResetOtpDispatch({
      actor: req.user,
      targetUserId: req.validatedParams.id,
    }),
  );
  return res
    .status(200)
    .json(new ApiResponse(200, { authorization }, "OTP dispatch retry processed"));
});

export const resendResetOtp = asyncHandler(async (req, res) => {
  const authorization = await safeOperation(() =>
    resendPasswordResetOtp({
      actor: req.user,
      targetUserId: req.validatedParams.id,
    }),
  );
  return res
    .status(200)
    .json(new ApiResponse(200, { authorization }, "OTP resend processed"));
});

export const requestPasswordReset = asyncHandler(async (req, res) => {
  await safeOperation(() => submitPasswordResetRequest(req.body.email));
  return res.status(202).json(
    new ApiResponse(
      202,
      { accepted: true },
      "If the account is eligible, your request will be reviewed",
    ),
  );
});

export const verifyPasswordReset = asyncHandler(async (req, res) => {
  const result = await safeOperation(() =>
    verifyPasswordResetOtp({
      email: req.body.email,
      code: req.body.code,
    }),
  );
  return res.status(200).json(
    new ApiResponse(
      200,
      result,
      "Verification succeeded",
    ),
  );
});

export const finishPasswordReset = asyncHandler(async (req, res) => {
  const result = await safeOperation(() =>
    completePasswordReset({
      completionAuthorization: req.body.completionAuthorization,
      password: req.body.password,
    }),
  );
  return res
    .status(200)
    .json(new ApiResponse(200, result, "Password changed; sign in with your new password"));
});
