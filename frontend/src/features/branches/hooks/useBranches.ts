import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  createBranch,
  deleteBranch,
  getBranch,
  getBranches,
  updateBranch,
  updateBranchStatus,
} from "../services/branch.service";
import type {
  GetBranchesParams,
  UpdateBranchData,
} from "../types/branch.types";

export const BRANCHES_QUERY_KEY = ["branches"];

export const useBranches = (
  params: GetBranchesParams = {},
  options: { enabled?: boolean } = {},
) =>
  useQuery({
    queryKey: [...BRANCHES_QUERY_KEY, params],
    queryFn: () => getBranches(params),
    enabled: options.enabled ?? true,
  });

export const useBranch = (id: string) =>
  useQuery({
    queryKey: [...BRANCHES_QUERY_KEY, id],
    queryFn: () => getBranch(id),
    enabled: Boolean(id),
  });

export const useCreateBranch = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createBranch,
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: BRANCHES_QUERY_KEY }),
  });
};

export const useUpdateBranch = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      data,
    }: {
      id: string;
      data: UpdateBranchData;
    }) => updateBranch(id, data),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: BRANCHES_QUERY_KEY }),
  });
};

export const useUpdateBranchStatus = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      updateBranchStatus(id, isActive),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: BRANCHES_QUERY_KEY }),
  });
};

export const useDeleteBranch = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteBranch,
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: BRANCHES_QUERY_KEY }),
  });
};
