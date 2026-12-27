import { useQuery } from "@tanstack/react-query";
import {
  getEmployeeWorkHistory,
  type EmployeeWorkHistoryCategory,
} from "@/services/employee.service";

export const useEmployeeWorkHistory = (
  employeeId: string,
  date: string,
  category: EmployeeWorkHistoryCategory,
  page: number,
  limit = 20,
) =>
  useQuery({
    queryKey: [
      "employee-work-history",
      employeeId,
      date,
      category,
      page,
      limit,
    ],
    queryFn: ({ signal }) =>
      getEmployeeWorkHistory(employeeId, date, category, page, limit, signal),
    enabled:
      /^[a-fA-F0-9]{24}$/.test(employeeId) &&
      /^\d{4}-\d{2}-\d{2}$/.test(date),
  });
