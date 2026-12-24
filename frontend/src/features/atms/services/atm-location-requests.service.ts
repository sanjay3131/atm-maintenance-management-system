import api from "@/lib/axios";
import type {
  ATMLocationRequest,
  ATMLocationRequestListResponse,
  ATMLocationRequestStatus,
  SubmitATMLocationRequestPayload,
  LocationRequestTargetType,
} from "../types/atm-location-request.types";

export const submitATMLocationRequest = async (
  payload: SubmitATMLocationRequestPayload,
): Promise<ATMLocationRequest> => {
  const response = await api.post<{ data: ATMLocationRequest }>(
    "/atm/location-requests",
    payload,
  );
  return response.data.data;
};

export const getATMLocationRequests = async ({
  status,
  targetType,
  atmId,
  branchId,
  jobId,
  bankId,
  search,
  districtId,
  regionId,
  employeeId,
  page = 1,
  limit = 20,
}: {
  status?: ATMLocationRequestStatus;
  targetType?: LocationRequestTargetType;
  atmId?: string;
  branchId?: string;
  jobId?: string;
  bankId?: string;
  search?: string;
  districtId?: string;
  regionId?: string;
  employeeId?: string;
  page?: number;
  limit?: number;
} = {}): Promise<ATMLocationRequestListResponse> => {
  const response = await api.get<{ data: ATMLocationRequestListResponse }>(
    "/atm/location-requests",
    {
      params: {
        ...(status ? { status } : {}),
        ...(targetType ? { targetType } : {}),
        ...(atmId ? { atmId } : {}),
        ...(branchId ? { branchId } : {}),
        ...(jobId ? { jobId } : {}),
        ...(bankId ? { bankId } : {}),
        ...(search?.trim() ? { search: search.trim() } : {}),
        ...(districtId ? { districtId } : {}),
        ...(regionId ? { regionId } : {}),
        ...(employeeId ? { employeeId } : {}),
        page,
        limit,
      },
    },
  );
  return response.data.data;
};

export const getATMLocationRequest = async (
  requestId: string,
): Promise<ATMLocationRequest> => {
  const response = await api.get<{ data: ATMLocationRequest }>(
    `/atm/location-requests/${requestId}`,
  );
  return response.data.data;
};

export const approveATMLocationRequest = async (
  requestId: string,
): Promise<ATMLocationRequest> => {
  const response = await api.post<{ data: ATMLocationRequest }>(
    `/atm/location-requests/${requestId}/approve`,
  );
  return response.data.data;
};

export const rejectATMLocationRequest = async (
  requestId: string,
  reason: string,
): Promise<ATMLocationRequest> => {
  const response = await api.post<{ data: ATMLocationRequest }>(
    `/atm/location-requests/${requestId}/reject`,
    { reason: reason.trim() },
  );
  return response.data.data;
};

export const reopenATMLocationRequests = async (
  atmId: string,
): Promise<{
  atmId: string;
  locationRequestReopenedAt: string;
  locationRequestReopenedBy: string;
}> => {
  const response = await api.post<{
    data: {
      atmId: string;
      locationRequestReopenedAt: string;
      locationRequestReopenedBy: string;
    };
  }>(`/atm/${atmId}/location-requests/reopen`);
  return response.data.data;
};

export const reopenBranchLocationRequests = async (
  branchId: string,
): Promise<{ branchId: string }> => {
  const response = await api.post<{ data: { branchId: string } }>(
    `/atm/branches/${branchId}/location-requests/reopen`,
  );
  return response.data.data;
};
