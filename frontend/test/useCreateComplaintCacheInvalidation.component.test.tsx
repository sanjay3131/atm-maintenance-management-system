import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useCreateComplaint } from "../src/features/complaints/hooks/useCreateComplaint";
import type { CreateComplaintData } from "../src/features/complaints/types/complaint.types";

const mocks = vi.hoisted(() => ({
  createComplaint: vi.fn(),
}));

vi.mock("../src/features/complaints/services/complaint.service", () => ({
  createComplaint: mocks.createComplaint,
}));

afterEach(() => {
  cleanup();
  mocks.createComplaint.mockReset();
});

describe("useCreateComplaint cache invalidation", () => {
  it("refreshes both complaint listings and Job-form complaint options", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const invalidateQueries = vi.spyOn(queryClient, "invalidateQueries");
    mocks.createComplaint.mockResolvedValue({
      _id: "complaint-1",
      targetType: "BRANCH",
      branchId: "64b000000000000000000002",
      status: "OPEN",
    });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useCreateComplaint(), { wrapper });
    const payload: CreateComplaintData = {
      title: "Branch power issue",
      natureOfWork: "Inspect the branch power supply.",
      targetType: "BRANCH",
      branchId: "64b000000000000000000002",
      reportedBy: "Admin",
      reportedVia: "phone",
      priority: "MEDIUM",
    };

    await act(async () => {
      await result.current.mutateAsync(payload);
    });

    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ["complaints", "admin-list"],
    });
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ["job-create-complaints"],
    });
    queryClient.clear();
  });
});
