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
  complete: vi.fn(),
  finalize: vi.fn(),
  getPendingUploads: vi.fn(),
  prepareImage: vi.fn(),
  upload: vi.fn(),
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({
    data: undefined,
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(async () => ({ data: undefined })),
  }),
  useQueryClient: () => ({
    getQueryData: () => undefined,
    invalidateQueries: vi.fn(async () => undefined),
  }),
}));

vi.mock("../src/features/jobs/hooks/useJobLifecycle", () => ({
  useCompleteJob: () => ({
    isPending: false,
    mutate: vi.fn(),
    mutateAsync: mocks.complete,
  }),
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
  default: ({
    children,
    onComplete,
  }: {
    children: ReactNode;
    onComplete?: () => void;
  }) => (
    <>
      {onComplete && (
        <button type="button" onClick={onComplete}>
          Open completion confirmation
        </button>
      )}
      {children}
    </>
  ),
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
  enableWizard = false,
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
        enableWizard={enableWizard}
        onPendingSelectionChange={onPendingSelectionChange}
      />
    </EmployeeLanguageContext.Provider>,
  );
  return { ...view, onPendingSelectionChange };
}

function makeCompletableJob(id: string): Job {
  const photos = (photoType: "before" | "after") =>
    Array.from({ length: 3 }, (_, index) => ({
      _id: `${id}-${photoType}-${index + 1}`,
      photoType,
      url: `https://fixture.test/${id}-${photoType}-${index + 1}.jpg`,
    }));
  return {
    ...makeJob(id),
    targetType: "ATM",
    atmId: {
      _id: "fixture-atm",
      atmId: "ATM-TEST-1",
      locationConfigured: true,
      location: { type: "Point", coordinates: [80.2707, 13.0827] },
    },
    beforePhotos: photos("before"),
    afterPhotos: photos("after"),
  };
}

function makeBranchJob(
  id: string,
  snapshotConfigured = true,
  snapshotLocation: [number, number] = [80.2707, 13.0827],
  branchLocation: [number, number] = [81, 14],
): Job {
  return {
    ...makeJob(id),
    targetType: "BRANCH",
    branchId: {
      _id: "fixture-branch",
      branchCode: "BR-TEST-1",
      branchName: "Test Branch",
      address: "1 Fixture Road",
      city: "Chennai",
      bankId: "fixture-bank",
      locationConfigured: true,
      location: { type: "Point", coordinates: branchLocation },
    },
    branchSnapshot: {
      branchId: "fixture-branch",
      branchCode: "BR-TEST-1",
      branchName: "Test Branch",
      address: "1 Fixture Road",
      city: "Chennai",
      bankId: "fixture-bank",
      bankName: "Fixture Bank",
      locationConfigured: snapshotConfigured,
      ...(snapshotConfigured
        ? {
            location: {
              type: "Point" as const,
              coordinates: snapshotLocation,
            },
          }
        : {}),
      capturedAt: "2026-01-01T00:00:00.000Z",
    },
  };
}

function makeCompletableBranchJob(id: string): Job {
  const job = makeBranchJob(id);
  const photos = (photoType: "before" | "after") =>
    Array.from({ length: 3 }, (_, index) => ({
      _id: `${id}-${photoType}-${index + 1}`,
      photoType,
      url: `https://fixture.test/${id}-${photoType}-${index + 1}.jpg`,
    }));
  return {
    ...job,
    beforePhotos: photos("before"),
    afterPhotos: photos("after"),
  };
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
let originalGeolocation: PropertyDescriptor | undefined;
let nextPreviewUrl = 0;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.complete.mockResolvedValue({});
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
  originalGeolocation = Object.getOwnPropertyDescriptor(
    navigator,
    "geolocation",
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
  if (originalGeolocation) {
    Object.defineProperty(navigator, "geolocation", originalGeolocation);
  } else {
    Reflect.deleteProperty(navigator, "geolocation");
  }
});

function setGeolocation(
  getCurrentPosition: Geolocation["getCurrentPosition"],
) {
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition },
  });
}

function freshPosition(
  latitude = 13.0827,
  longitude = 80.2707,
  timestamp = Date.now(),
): GeolocationPosition {
  return {
    coords: {
      latitude,
      longitude,
      accuracy: 9,
      altitude: null,
      altitudeAccuracy: null,
      heading: null,
      speed: null,
      toJSON: () => ({}),
    },
    timestamp,
    toJSON: () => ({}),
  };
}

function openCompletionConfirmation() {
  fireEvent.click(
    screen.getByRole("button", { name: "Open completion confirmation" }),
  );
  return screen.getByRole("button", { name: "Confirm completion" });
}

describe("EmployeeFieldWorkPanel job changes", () => {
  it("prepares oversized selections sequentially and retains successes after a failure", async () => {
    const firstPreparation = deferred<File>();
    const oversizedPhoto = new File(
      [new Uint8Array(6 * 1024 * 1024)],
      "large-photo.jpg",
      { type: "image/jpeg" },
    );
    const corruptPhoto = new File(["corrupt"], "corrupt-photo.png", {
      type: "image/png",
    });
    const oversizedPreparedPhoto = new File(
      [new Uint8Array(6 * 1024 * 1024)],
      "too-large.png",
      { type: "image/jpeg" },
    );
    const preparedPhoto = new File(["prepared"], "large-photo.jpg", {
      type: "image/jpeg",
    });
    mocks.prepareImage.mockImplementation((file: File) => {
      if (file.name === "large-photo.jpg") return firstPreparation.promise;
      if (file.name === "corrupt-photo.png") {
        return Promise.reject(new Error("decode failed"));
      }
      return Promise.resolve(oversizedPreparedPhoto);
    });

    renderPanel(makeJob("large-photo-selection"));
    fireEvent.change(screen.getByLabelText("Choose Before photos"), {
      target: { files: [oversizedPhoto, corruptPhoto, photoFile()] },
    });

    await waitFor(() => expect(mocks.prepareImage).toHaveBeenCalledTimes(1));
    await act(async () => Promise.resolve());
    expect(mocks.prepareImage).toHaveBeenCalledTimes(1);

    await act(async () => firstPreparation.resolve(preparedPhoto));
    await waitFor(() => expect(mocks.prepareImage).toHaveBeenCalledTimes(3));
    expect(await screen.findByAltText("Before photo 1")).toBeTruthy();
    expect(screen.queryByAltText("Before photo 2")).toBeNull();
    expect(mocks.prepareImage.mock.calls.map(([file]) => file.name)).toEqual([
      "large-photo.jpg",
      "corrupt-photo.png",
      "evidence.png",
    ]);
    await waitFor(() =>
      expect(screen.queryByText("Preparing Before photos...")).toBeNull(),
    );
    fireEvent.click(screen.getByRole("button", { name: "Upload Before Photos" }));
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(1));
    expect(mocks.upload.mock.calls[0][0].files[0]).toBe(preparedPhoto);
  });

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

  it("revokes already prepared previews if a later photo is cancelled by a job switch", async () => {
    const secondPreparation = deferred<File>();
    mocks.prepareImage.mockImplementation((file: File) =>
      file.name === "second.png"
        ? secondPreparation.promise
        : Promise.resolve(file),
    );
    const view = renderPanel(makeJob("first"));
    const firstPhoto = new File(["first"], "first.png", {
      type: "image/png",
    });
    const secondPhoto = new File(["second"], "second.png", {
      type: "image/png",
    });

    fireEvent.change(screen.getByLabelText("Choose Before photos"), {
      target: { files: [firstPhoto, secondPhoto] },
    });
    await waitFor(() => expect(mocks.prepareImage).toHaveBeenCalledTimes(2));
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);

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
    await act(async () => secondPreparation.resolve(secondPhoto));

    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:pending-1");
    expect(screen.queryByAltText("Before photo 1")).toBeNull();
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

describe("EmployeeFieldWorkPanel target-aware Step 1 GPS verification", () => {
  it("verifies against the immutable configured Branch snapshot, not changed live coordinates", async () => {
    setGeolocation(
      vi.fn((success: PositionCallback) => success(freshPosition())),
    );
    renderPanel(makeBranchJob("branch-snapshot"), vi.fn(), true);

    fireEvent.click(screen.getByRole("button", { name: "Verify Location" }));

    expect(await screen.findByText("Within 20 m")).toBeTruthy();
    expect(screen.getByText("Distance from Branch")).toBeTruthy();
    expect(screen.getByText("Test Branch")).toBeTruthy();
    expect(
      screen.queryByText(/ATM target|ATM location is not configured/),
    ).toBeNull();
  });

  it("uses current Branch coordinates only for an originally unconfigured snapshot", async () => {
    setGeolocation(
      vi.fn((success: PositionCallback) =>
        success(freshPosition(0, 0)),
      ),
    );
    renderPanel(
      makeBranchJob("branch-fallback", false, [80.2707, 13.0827], [0, 0]),
      vi.fn(),
      true,
    );

    fireEvent.click(screen.getByRole("button", { name: "Verify Location" }));

    expect(await screen.findByText("Within 20 m")).toBeTruthy();
    expect(screen.getByText("Distance from Branch")).toBeTruthy();
  });

  it("keeps Step 1 blocked and gives a Branch-specific error when the snapshot is missing", async () => {
    const getCurrentPosition = vi.fn();
    setGeolocation(getCurrentPosition);
    renderPanel(makeJob("branch-missing-snapshot"), vi.fn(), true);

    fireEvent.click(screen.getByRole("button", { name: "Verify Location" }));

    expect(
      screen.getAllByText(
        "Branch GPS target snapshot is invalid. Review the Branch Job target before continuing.",
      ).length,
    ).toBeGreaterThan(0);
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  it("keeps Step 1 blocked when the employee is outside the Branch radius", async () => {
    setGeolocation(
      vi.fn((success: PositionCallback) =>
        success(freshPosition(13.084, 80.2707)),
      ),
    );
    renderPanel(makeBranchJob("branch-outside"), vi.fn(), true);

    fireEvent.click(screen.getByRole("button", { name: "Verify Location" }));

    expect(
      await screen.findByText(/meters away from the Branch\. Must be within 20 meters/),
    ).toBeTruthy();
    expect(screen.queryByText("Location verified successfully.")).toBeNull();
  });

  it("ignores a late Step 1 GPS response after switching jobs", async () => {
    let resolvePosition!: PositionCallback;
    setGeolocation(
      vi.fn((success: PositionCallback) => {
        resolvePosition = success;
      }),
    );
    const view = renderPanel(makeBranchJob("branch-gps-old"), vi.fn(), true);
    fireEvent.click(screen.getByRole("button", { name: "Verify Location" }));

    view.rerender(
      <EmployeeLanguageContext.Provider
        value={{
          language: "en",
          setLanguage: vi.fn(),
          t: (key, values) => translate("en", key, values),
        }}
      >
        <EmployeeFieldWorkPanel
          job={makeBranchJob("branch-gps-new")}
          enableWizard
        />
      </EmployeeLanguageContext.Provider>,
    );
    await act(async () => resolvePosition(freshPosition()));

    expect(screen.getByText("Not checked")).toBeTruthy();
    expect(screen.queryByText("Within 20 m")).toBeNull();
  });
});

    describe("EmployeeFieldWorkPanel automatic completion GPS verification", () => {
      it("acquires fresh GPS after confirmation and completes without a prior manual capture", async () => {
        const getCurrentPosition = vi.fn((success: PositionCallback) => {
          success(freshPosition());
        });
        setGeolocation(getCurrentPosition);
        renderPanel(makeCompletableJob("gps-success"), vi.fn(), true);

        fireEvent.click(openCompletionConfirmation());

        await waitFor(() => expect(mocks.complete).toHaveBeenCalledTimes(1));
        expect(getCurrentPosition).toHaveBeenCalledWith(
          expect.any(Function),
          expect.any(Function),
          { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
        );
        expect(mocks.complete.mock.calls[0][0]).toMatchObject({
          jobId: "gps-success",
          data: {
            gps: {
              latitude: 13.0827,
              longitude: 80.2707,
              accuracy: 9,
            },
          },
        });
        expect(mocks.complete.mock.calls[0][0].data.gps.capturedAtMs).toEqual(
          expect.any(Number),
        );
      });

      it("automatically completes a Branch job using fresh GPS and its snapshot target", async () => {
        const getCurrentPosition = vi.fn((success: PositionCallback) => {
          success(freshPosition());
        });
        setGeolocation(getCurrentPosition);
        renderPanel(makeCompletableBranchJob("branch-gps-success"), vi.fn(), true);

        fireEvent.click(openCompletionConfirmation());

        await waitFor(() => expect(mocks.complete).toHaveBeenCalledTimes(1));
        expect(mocks.complete.mock.calls[0][0]).toMatchObject({
          jobId: "branch-gps-success",
          data: {
            gps: {
              latitude: 13.0827,
              longitude: 80.2707,
              accuracy: 9,
            },
          },
        });
        expect(getCurrentPosition).toHaveBeenCalledTimes(1);
      });

      it("shows permission failure and permits retry with a new GPS request", async () => {
        const getCurrentPosition = vi
          .fn<Geolocation["getCurrentPosition"]>()
          .mockImplementationOnce((_success, error) => {
            error?.({
              code: 1,
              message: "Permission denied",
              PERMISSION_DENIED: 1,
            } as GeolocationPositionError);
          })
          .mockImplementationOnce((success) => {
            success(freshPosition());
          });
        setGeolocation(getCurrentPosition);
        renderPanel(makeCompletableJob("gps-retry"), vi.fn(), true);

        fireEvent.click(openCompletionConfirmation());
        expect(
          await screen.findByText(
            "Location permission is required to continue. Allow location access in your browser and try again.",
          ),
        ).toBeTruthy();
        expect(mocks.complete).not.toHaveBeenCalled();

        fireEvent.click(openCompletionConfirmation());
        await waitFor(() => expect(mocks.complete).toHaveBeenCalledTimes(1));
        expect(getCurrentPosition).toHaveBeenCalledTimes(2);
      });

      it.each([
        [
          2,
          "Your current location is unavailable. Check your device location settings and retry.",
          "POSITION_UNAVAILABLE",
        ],
        [
          3,
          "Getting your location took too long. Move to an area with a clear GPS signal and retry.",
          "TIMEOUT",
        ],
      ])("shows GPS error code %s and allows another attempt", async (code, message, errorName) => {
        const getCurrentPosition = vi
          .fn<Geolocation["getCurrentPosition"]>()
          .mockImplementationOnce((_success, error) => {
            error?.({
              code,
              message: String(errorName),
              POSITION_UNAVAILABLE: 2,
              TIMEOUT: 3,
            } as GeolocationPositionError);
          })
          .mockImplementationOnce((success) => success(freshPosition()));
        setGeolocation(getCurrentPosition);
        renderPanel(makeCompletableJob(`gps-error-${code}`), vi.fn(), true);

        fireEvent.click(openCompletionConfirmation());
        expect(await screen.findByText(message)).toBeTruthy();
        expect(mocks.complete).not.toHaveBeenCalled();

        fireEvent.click(openCompletionConfirmation());
        await waitFor(() => expect(mocks.complete).toHaveBeenCalledTimes(1));
      });

      it("rejects a fresh location outside the 20 metre radius with the actual distance", async () => {
        setGeolocation(
          vi.fn((success: PositionCallback) => {
            success(freshPosition(13.084, 80.2707));
          }),
        );
        renderPanel(makeCompletableJob("gps-outside"), vi.fn(), true);

        fireEvent.click(openCompletionConfirmation());

        const error = await screen.findByRole("alert");
        expect(error.textContent).toMatch(
          /meters away from the ATM\. Must be within 20 meters/,
        );
        expect(mocks.complete).not.toHaveBeenCalled();
      });

      it("rejects stale GPS evidence and reports the freshness requirement", async () => {
        setGeolocation(
          vi.fn((success: PositionCallback) => {
            success(freshPosition(13.0827, 80.2707, Date.now() - 121_000));
          }),
        );
        renderPanel(makeCompletableJob("gps-stale"), vi.fn(), true);

        fireEvent.click(openCompletionConfirmation());

        expect(
          await screen.findByText(
            "GPS location is older than 2 minutes. Capture GPS again before completing the job.",
          ),
        ).toBeTruthy();
        expect(mocks.complete).not.toHaveBeenCalled();
      });

      it("reports missing ATM target coordinates without submitting completion", async () => {
        const getCurrentPosition = vi.fn();
        setGeolocation(getCurrentPosition);
        const job = makeCompletableJob("gps-no-target");
        job.atmId = { _id: "fixture-atm", locationConfigured: false };
        renderPanel(job, vi.fn(), true);

        fireEvent.click(openCompletionConfirmation());

        expect(
          await screen.findByText(
            "ATM location is not configured. Contact an administrator before completing this job.",
          ),
        ).toBeTruthy();
        expect(getCurrentPosition).not.toHaveBeenCalled();
        expect(mocks.complete).not.toHaveBeenCalled();
      });

      it("serializes rapid confirmation clicks while GPS is pending", async () => {
        let resolvePosition!: PositionCallback;
        const getCurrentPosition = vi.fn((success: PositionCallback) => {
          resolvePosition = success;
        });
        setGeolocation(getCurrentPosition);
        renderPanel(makeCompletableJob("gps-duplicate"), vi.fn(), true);

        const confirm = openCompletionConfirmation();
        act(() => {
          fireEvent.click(confirm);
          fireEvent.click(confirm);
        });

        expect(getCurrentPosition).toHaveBeenCalledTimes(1);
        await waitFor(() =>
          expect(screen.getByRole("dialog").textContent).toContain(
            "Verifying location...",
          ),
        );
        await act(async () => resolvePosition(freshPosition()));
        await waitFor(() => expect(mocks.complete).toHaveBeenCalledTimes(1));
      });

      it("ignores a GPS response after switching to another job", async () => {
        let resolvePosition!: PositionCallback;
        setGeolocation(
          vi.fn((success: PositionCallback) => {
            resolvePosition = success;
          }),
        );
        const view = renderPanel(makeCompletableJob("gps-old"), vi.fn(), true);

        fireEvent.click(openCompletionConfirmation());

        view.rerender(
          <EmployeeLanguageContext.Provider
            value={{
              language: "en",
              setLanguage: vi.fn(),
              t: (key, values) => translate("en", key, values),
            }}
          >
            <EmployeeFieldWorkPanel
              job={makeCompletableJob("gps-new")}
              enableWizard
            />
          </EmployeeLanguageContext.Provider>,
        );
        await act(async () => resolvePosition(freshPosition()));

        expect(mocks.complete).not.toHaveBeenCalled();
        expect(screen.queryByRole("dialog")).toBeNull();
      });

      it("allows a fresh GPS retry when the completion API fails", async () => {
        mocks.complete
          .mockRejectedValueOnce(new Error("Service unavailable"))
          .mockResolvedValueOnce({});
        const getCurrentPosition = vi.fn((success: PositionCallback) => {
          success(freshPosition());
        });
        setGeolocation(getCurrentPosition);
        renderPanel(makeCompletableJob("gps-api-retry"), vi.fn(), true);

        fireEvent.click(openCompletionConfirmation());
        await waitFor(() => expect(mocks.complete).toHaveBeenCalledTimes(1));
        expect(screen.getByRole("dialog")).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: "Confirm completion" }));
        await waitFor(() => expect(mocks.complete).toHaveBeenCalledTimes(2));
        expect(getCurrentPosition).toHaveBeenCalledTimes(2);
      });
    });
