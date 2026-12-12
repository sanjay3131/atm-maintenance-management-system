import ApiResponse from "../../utils/ApiResponse.js";
import asyncHandler from "../../utils/asyncHandler.js";
import {
  createBranch as createBranchRecord,
  getBranchById as findBranchById,
  listBranches as findBranches,
  softDeleteBranch as softDeleteBranchRecord,
  updateBranch as updateBranchRecord,
  updateBranchStatus as updateBranchStatusRecord,
} from "./branch.service.js";

export const createBranch = asyncHandler(async (req, res) => {
  const branch = await createBranchRecord(req.body, req.user._id);
  return res
    .status(201)
    .json(new ApiResponse(201, branch, "Branch created successfully"));
});

export const listBranches = asyncHandler(async (req, res) => {
  const result = await findBranches(req.validatedQuery);
  return res
    .status(200)
    .json(new ApiResponse(200, result, "Branches fetched successfully"));
});

export const getBranchById = asyncHandler(async (req, res) => {
  const branch = await findBranchById(req.validatedParams.id);
  return res
    .status(200)
    .json(new ApiResponse(200, branch, "Branch fetched successfully"));
});

export const updateBranch = asyncHandler(async (req, res) => {
  const branch = await updateBranchRecord(
    req.validatedParams.id,
    req.body,
    req.user._id,
  );
  return res
    .status(200)
    .json(new ApiResponse(200, branch, "Branch updated successfully"));
});

export const updateBranchStatus = asyncHandler(async (req, res) => {
  const branch = await updateBranchStatusRecord(
    req.validatedParams.id,
    req.body.isActive,
    req.user._id,
  );
  return res
    .status(200)
    .json(new ApiResponse(200, branch, "Branch status updated successfully"));
});

export const deleteBranch = asyncHandler(async (req, res) => {
  const branch = await softDeleteBranchRecord(
    req.validatedParams.id,
    req.user._id,
  );
  return res
    .status(200)
    .json(new ApiResponse(200, branch, "Branch deleted successfully"));
});
