import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EmployeeLanguageContext,
  translate,
} from "../src/features/employee-portal/i18n";
import EmployeeFieldWorkPanel from "../src/features/jobs/components/EmployeeFieldWorkPanel";
import type { Job } from "../src/features/jobs/types/job.types";

const mocks = vi.hoisted(() => ({
  finalize: vi.fn(),
  getPendingUploads: vi.fn(),
  prepareImage: vi.fn(),
  upload: vi.fn(),
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ getQueryData: () => undefined }),
}));

vi.mock("../src/features/jobs/hooks/useJobLifecycle", () => ({
  useCompleteJob: () => ({ isPending: false, mutate: vi.fn() }),
  useFinalizeJobPhoto: () => ({ mutateAsync: mocks.finalize }),
  useUploadJobPhoto: () => ({ mutateAsync: mocks.upload }),
}));

vi.mock("../src/features/jobs/hooks/useJobMaterialUsage", () => ({
  useJobMaterialUsage: () => ({ data: [] }),
}));

vi.mock("../src/features/atms/hooks/useATMLocationRequests", () => ({
  useSubmitATMLocationRequest: () => ({
    isPending: false,
    mutateAsync: vi.fn(),
  }),
}));

vi.mock("../src/features/jobs/services/jobs.service", () => ({
  getPendingJobPhotoUploads: mocks.getPendingUploads,
}));

vi.mock("../src/features/jobs/utils/imagePreparation", () => ({
  ImagePreparationError: class ImagePreparationError extends Error {},
  prepareImageForUpload: mocks.prepareImage,
}));

vi.mock("../src/features/jobs/components/JobPhotoGallery", () => ({
  default: () => null,
}));

vi.mock("../src/features/jobs/components/EmployeeJobWorkflowWizard", () => ({
  default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

function makeJob(id: string): Job {
  return {
    _id: id,
    jobId: `JOB-${id}`,
    title: `Job ${id}`,
    workType: "repair",
    priority: "medium",
    status: "IN_PROGRESS",
    targetType: "BRANCH",
    beforePhotos: [],
    afterPhotos: [],
    additionalWorkers: [],
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

function renderPanel(
  job: Job,
  onPendingSelectionChange = vi.fn(),
) {
  const view = render(
    <EmployeeLanguageContext.Provider
      value={{
        language: "en",
        setLanguage: vi.fn(),
        t: (key, values) => translate("en", key, values),
      }}
    >
      <EmployeeFieldWorkPanel
        job={job}
        onPendingSelectionChange={onPendingSelectionChange}
      />
    </EmployeeLanguageContext.Provider>,
  );
  return { ...view, onPendingSelectionChange };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

const photoFile = () => new File(["photo"], "evidence.png", { type: "image/png" });

let originalCreateObjectURL: PropertyDescriptor | undefined;
let originalRevokeObjectURL: PropertyDescriptor | undefined;
let nextPreviewUrl = 0;

beforeEach(() => {
  vi.clearAllMocks();
  nextPreviewUrl = 0;
  mocks.getPendingUploads.mockResolvedValue([]);
  mocks.prepareImage.mockImplementation(async (file: File) => file);
  mocks.upload.mockResolvedValue({
    status: "finalized",
    finalizationPending: false,
    uploadIntentId: "intent-default",
    clientPhotoId: "client-default",
  });
  mocks.finalize.mockResolvedValue({});
  originalCreateObjectURL = Object.getOwnPropertyDescriptor(
    URL,
    "createObjectURL",
  );
  originalRevokeObjectURL = Object.getOwnPropertyDescriptor(
    URL,
    "revokeObjectURL",
  );
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn(() => `blob:pending-${++nextPreviewUrl}`),
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  if (originalCreateObjectURL) {
    Object.defineProperty(URL, "createObjectURL", originalCreateObjectURL);
  } else {
    Reflect.deleteProperty(URL, "createObjectURL");
  }
  if (originalRevokeObjectURL) {
    Object.defineProperty(URL, "revokeObjectURL", originalRevokeObjectURL);
  } else {
    Reflect.deleteProperty(URL, "revokeObjectURL");
  }
});

describe("EmployeeFieldWorkPanel job changes", () => {
  it("discards pending Before and After selections and revokes their previews", async () => {
    const pendingSelectionChange = vi.fn();
    const view = renderPanel(makeJob("first"), pendingSelectionChange);

    fireEvent.change(screen.getByLabelText("Choose Before photos"), {
      target: { files: [photoFile()] },
    });
    await screen.findByAltText("Before photo 1");
    fireEvent.change(screen.getByLabelText("Choose After photos"), {
      target: { files: [photoFile()] },
    });

    await screen.findByAltText("After photo 1");

    view.rerender(
      <EmployeeLanguageContext.Provider
        value={{
          language: "en",
          setLanguage: vi.fn(),
          t: (key, values) => translate("en", key, values),
        }}
      >
        <EmployeeFieldWorkPanel
          job={makeJob("second")}
          onPendingSelectionChange={pendingSelectionChange}
        />
      </EmployeeLanguageContext.Provider>,
    );

    expect(screen.queryByAltText("Before photo 1")).toBeNull();
    expect(screen.queryByAltText("After photo 1")).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:pending-1");
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:pending-2");
    expect(pendingSelectionChange.mock.calls).toEqual([[true], [true], [false]]);
  });

  it("aborts active image preparation and ignores a late preparation result", async () => {
    const preparation = deferred<File>();
    mocks.prepareImage.mockReturnValue(preparation.promise);
    const view = renderPanel(makeJob("first"));

    fireEvent.change(screen.getByLabelText("Choose Before photos"), {
      target: { files: [photoFile()] },
    });
    await waitFor(() => expect(mocks.prepareImage).toHaveBeenCalledTimes(1));
    const { signal } = mocks.prepareImage.mock.calls[0][1] as {
      signal: AbortSignal;
    };

    view.rerender(
      <EmployeeLanguageContext.Provider
        value={{
          language: "en",
          setLanguage: vi.fn(),
          t: (key, values) => translate("en", key, values),
        }}
      >
        <EmployeeFieldWorkPanel job={makeJob("second")} />
      </EmployeeLanguageContext.Provider>,
    );
    expect(signal.aborted).toBe(true);

    await act(async () => preparation.resolve(photoFile()));
    expect(screen.queryByAltText("Before photo 1")).toBeNull();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("finishes an active upload for its original job without updating the new job", async () => {
    const upload = deferred<{
      status: "uploaded";
      finalizationPending: true;
      uploadIntentId: string;
      clientPhotoId: string;
    }>();
    mocks.upload.mockReturnValue(upload.promise);
    const pendingSelectionChange = vi.fn();
    const view = renderPanel(makeJob("first"), pendingSelectionChange);

    fireEvent.change(screen.getByLabelText("Choose After photos"), {
      target: { files: [photoFile()] },
    });
    await screen.findByAltText("After photo 1");
    fireEvent.click(screen.getByRole("button", { name: "Upload After Photos" }));
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(1));

    const uploadRequest = mocks.upload.mock.calls[0][0] as {
      jobId: string;
      clientPhotoId: string;
    };
    view.rerender(
      <EmployeeLanguageContext.Provider
        value={{
          language: "en",
          setLanguage: vi.fn(),
          t: (key, values) => translate("en", key, values),
        }}
      >
        <EmployeeFieldWorkPanel
          job={makeJob("second")}
          onPendingSelectionChange={pendingSelectionChange}
        />
      </EmployeeLanguageContext.Provider>,
    );

    await act(async () => {
      upload.resolve({
        status: "uploaded",
        finalizationPending: true,
        uploadIntentId: "intent-first-job",
        clientPhotoId: uploadRequest.clientPhotoId,
      });
    });

    await waitFor(() => expect(mocks.finalize).toHaveBeenCalledTimes(1));
    expect(mocks.finalize.mock.calls[0][0]).toEqual({
      jobId: "first",
      uploadIntentId: "intent-first-job",
    });
    expect(screen.queryByAltText("After photo 1")).toBeNull();
    expect(pendingSelectionChange.mock.calls).toEqual([[true], [false]]);
  });
});
