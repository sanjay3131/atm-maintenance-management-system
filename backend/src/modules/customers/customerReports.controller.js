import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";
import ApiError from "../../utils/ApiError.js";
import { access } from "../customerPublications/customerReads.js";
import {
  createCustomerAMCWorkbook,
  createCustomerJobWorkbook,
  customerReportFilename,
  parseCustomerReportFilters,
  sendCustomerWorkbook,
} from "./customerReports.service.js";

export function reportRows(rows, filters) {
  const range = filters.dateFilter.createdAt;
  return rows
    .filter(
      (r) => !range || (r.createdAt >= range.$gte && r.createdAt < range.$lt),
    )
    .sort((a, b) => a.completedAt - b.completedAt);
}
function filtersFor(req) {
  if (req.query.amcStatus !== undefined && req.query.amcStatus !== "COMPLETED")
    throw new ApiError(400, "Only completed Audits are available");
  return parseCustomerReportFilters(req.query);
}
export const getCustomerReportSummary = asyncHandler(async (req, res) => {
  const filters = filtersFor(req);
  const jobs = reportRows(await access(req, res, "service"), filters);
  const audits = reportRows(await access(req, res, "audit"), filters);
  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        {
          dateRange: filters.fromDate
            ? { fromDate: filters.fromDate, toDate: filters.toDate }
            : null,
          totalJobs: jobs.length,
          completedAMCs: audits.length,
        },
        "Customer report summary fetched",
      ),
    );
});
function exportReport(kind) {
  return asyncHandler(async (req, res) => {
    const filters = filtersFor(req);
    const rows = reportRows(await access(req, res, kind), filters);
    const audit = kind === "audit";
    const workbook = await (
      audit ? createCustomerAMCWorkbook : createCustomerJobWorkbook
    )(rows, filters);
    // Recheck access after rendering a potentially large workbook.
    const fresh = reportRows(await access(req, res, kind), filters);
    if (JSON.stringify(rows) !== JSON.stringify(fresh))
      throw new ApiError(409, "Records changed. Refresh and retry.");
    await sendCustomerWorkbook(
      res,
      customerReportFilename(
        audit ? "customer-completed-audit" : "customer-service-history",
        filters,
      ),
      workbook,
    );
  });
}
export const exportCustomerJobReport = exportReport("service");
export const exportCustomerAMCReport = exportReport("audit");
