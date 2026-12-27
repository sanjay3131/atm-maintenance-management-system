import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";
import { getEmployeeWorkHistory as loadEmployeeWorkHistory } from "./employeeWorkHistory.service.js";

export const getEmployeeWorkHistory = asyncHandler(async (req, res) => {
  const result = await loadEmployeeWorkHistory({
    employeeId: req.params.employeeId,
    ...req.validatedQuery,
  });
  return res
    .status(200)
    .json(new ApiResponse(200, result, "Employee work history retrieved"));
});
