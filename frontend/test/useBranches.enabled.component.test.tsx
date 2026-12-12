import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useBranches } from "../src/features/branches/hooks/useBranches";

const mocks = vi.hoisted(() => ({
  getBranches: vi.fn(),
}));

vi.mock("../src/features/branches/services/branch.service", () => ({
  createBranch: vi.fn(),
  deleteBranch: vi.fn(),
  getBranch: vi.fn(),
  getBranches: mocks.getBranches,
  updateBranch: vi.fn(),
  updateBranchStatus: vi.fn(),
}));

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("useBranches enabled option", () => {
  it("does not fetch when disabled", async () => {
    const wrapper = createWrapper();
    const { result } = renderHook(
      () => useBranches({ isActive: true }, { enabled: false }),
      { wrapper },
    );

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(result.current.fetchStatus).toBe("idle");
    expect(mocks.getBranches).not.toHaveBeenCalled();
  });

  it("keeps existing callers enabled by default", async () => {
    const params = { isActive: true, page: 1, limit: 10 };
    mocks.getBranches.mockResolvedValue({
      branches: [],
      pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
    });

    renderHook(() => useBranches(params), { wrapper: createWrapper() });

    await waitFor(() => expect(mocks.getBranches).toHaveBeenCalledWith(params));
  });
});
