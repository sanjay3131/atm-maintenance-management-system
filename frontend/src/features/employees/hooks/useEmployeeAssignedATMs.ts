import { useQuery } from "@tanstack/react-query";
import { getEmployeeAssignedATMs } from "@/services/employee.service";

export const useEmployeeAssignedATMs = (
  employeeId: string,
  page: number,
  limit = 20,
) =>
  useQuery({
    queryKey: ["employee", employeeId, "atms", page, limit],
    queryFn: ({ signal }) =>
      getEmployeeAssignedATMs(employeeId, page, limit, signal),
    enabled: /^[a-fA-F0-9]{24}$/.test(employeeId),
  });
