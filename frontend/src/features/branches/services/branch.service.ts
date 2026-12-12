import api from "@/lib/axios";
import type {
  Branch,
  BranchListResult,
  CreateBranchData,
  GetBranchesParams,
  UpdateBranchData,
} from "../types/branch.types";

interface ApiResponse<T> {
  data: T;
}

export const getBranches = async (
  params: GetBranchesParams = {},
): Promise<BranchListResult> => {
  const response = await api.get<ApiResponse<BranchListResult>>("/branches", {
    params,
  });
  return response.data.data;
};

export const getBranch = async (id: string): Promise<Branch> => {
  const response = await api.get<ApiResponse<Branch>>(`/branches/${id}`);
  return response.data.data;
};

export const createBranch = async (data: CreateBranchData): Promise<Branch> => {
  const response = await api.post<ApiResponse<Branch>>("/branches", data);
  return response.data.data;
};

export const updateBranch = async (
  id: string,
  data: UpdateBranchData,
): Promise<Branch> => {
  const response = await api.patch<ApiResponse<Branch>>(
    `/branches/${id}`,
    data,
  );
  return response.data.data;
};

export const updateBranchStatus = async (
  id: string,
  isActive: boolean,
): Promise<Branch> => {
  const response = await api.patch<ApiResponse<Branch>>(
    `/branches/${id}/status`,
    { isActive },
  );
  return response.data.data;
};

export const deleteBranch = async (id: string): Promise<Branch> => {
  const response = await api.delete<ApiResponse<Branch>>(`/branches/${id}`);
  return response.data.data;
};
