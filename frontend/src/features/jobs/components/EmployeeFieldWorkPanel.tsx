import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import {
  Camera,
  CircleCheck,
  ImagePlus,
  ClipboardCheck,
  Package,
  LoaderCircle,
  MapPin,
  Replace,
  Trash2,
  Upload,
} from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useCallback,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useSubmitATMLocationRequest } from "@/features/atms/hooks/useATMLocationRequests";
import { getATMLocationRequests } from "@/features/atms/services/atm-location-requests.service";
import {
  canSubmitEmployeeATMLocationRequest,
  isAcceptableATMLocationRequestAccuracy,
} from "@/features/atms/atmLocationRequest.utils";
import JobPhotoGallery from "@/features/jobs/components/JobPhotoGallery";
import EmployeeJobWorkflowWizard, {
  type EmployeeWorkflowWizardStep,
} from "@/features/jobs/components/EmployeeJobWorkflowWizard";
import {
  useCompleteJob,
  useFinalizeJobPhoto,
  useUploadJobPhoto,
} from "../hooks/useJobLifecycle";
import { useJobMaterialUsage } from "../hooks/useJobMaterialUsage";
import type { Job, JobPhoto } from "../types/job.types";
import {
  getPendingJobPhotoUploads,
  type CompleteJobData,
  type JobPhotoType,
  type PendingJobPhotoUpload,
} from "../services/jobs.service";
import {
  EMPLOYEE_REQUIRED_PHOTOS_PER_TYPE,
  getEmployeeGpsWorkflowStatus,
} from "../utils/employeeJobDetails.utils";
import {
  getEmployeeJobGpsTarget,
  getEmployeeJobTargetDetails,
} from "../utils/employeeJobTarget.utils";
import {
  employeeErrorMessage,
  employeeLanguageClasses,
  useEmployeeLanguage,
  type EmployeeTranslationKey,
} from "@/features/employee-portal/i18n";
import { prepareImageForUpload } from "../utils/imagePreparation";
import { createFinalizationRetryCoordinator } from "../utils/finalizationRetry";
import {
  getEligiblePhotoUploads,
  processPhotoUploadQueue,
  withPhotoUploadLock,
  type PhotoUploadQueueStatus,
} from "../utils/photoUploadQueue";
import {
  getGpsCaptureFreshness,
  isGpsCaptureFresh,
  GPS_CAPTURE_MAX_AGE_MS,
} from "../utils/gpsFreshness.utils";

const REQUIRED_PHOTOS_PER_TYPE = EMPLOYEE_REQUIRED_PHOTOS_PER_TYPE;
const MAX_PHOTOS_PER_TYPE = 3;
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const ALLOWED_FILE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

interface GpsPosition {
  latitude: number;
  longitude: number;
  accuracy: number;
  capturedAtMs: number;
}

interface PendingPhoto {
  id: string;
  clientPhotoId: string;
  file: File;
  photoType: JobPhotoType;
  previewUrl: string;
}

type PhotoSelection = Record<JobPhotoType, PendingPhoto[]>;
type PhotoCounts = Record<JobPhotoType, number>;
type PendingUploadStatus = PhotoUploadQueueStatus;
type ActualCleanerType = "INTERNAL" | "OUTSOURCED";

const EMPTY_SELECTION: PhotoSelection = { before: [], after: [] };

function getApiErrorMessage(
  error: unknown,
  t: ReturnType<typeof useEmployeeLanguage>["t"],
  language: "ta" | "en",
) {
  const fallback = t("The request could not be completed.");
  if (isAxiosError<{ message?: string }>(error)) {
    return employeeErrorMessage(
      error.response?.data?.message || "The request could not be completed.",
      "The request could not be completed.",
      language,
      t,
    );
  }
  return error instanceof Error
    ? employeeErrorMessage(
        error.message,
        "The request could not be completed.",
        language,
        t,
      )
    : fallback;
}

function getGeolocationError(
  error: GeolocationPositionError,
  t: ReturnType<typeof useEmployeeLanguage>["t"],
) {
  if (error.code === error.PERMISSION_DENIED) {
    return t(
      "Location permission is required to continue. Allow location access in your browser and try again.",
    );
  }
  if (error.code === error.POSITION_UNAVAILABLE) {
    return t(
      "Your current location is unavailable. Check your device location settings and retry.",
    );
  }
  if (error.code === error.TIMEOUT) {
    return t(
      "Getting your location took too long. Move to an area with a clear GPS signal and retry.",
    );
  }
  return t("Could not get your location. Please retry.");
}

function getOutsideRadiusMessage(
  distance: number,
  targetType: "ATM" | "BRANCH",
  t: ReturnType<typeof useEmployeeLanguage>["t"],
) {
  return t(
    targetType === "BRANCH"
      ? "You are {distance} meters away from the Branch. Must be within 20 meters."
      : "You are {distance} meters away from the ATM. Must be within 20 meters.",
    { distance },
  );
}

class CompletionGpsVerificationError extends Error {}

function calculateDistanceMeters(
  latitude: number,
  longitude: number,
  atmLatitude: number,
  atmLongitude: number,
) {
  const earthRadius = 6371e3;
  const latitudeRadians = (latitude * Math.PI) / 180;
  const atmLatitudeRadians = (atmLatitude * Math.PI) / 180;
  const latitudeDelta = ((atmLatitude - latitude) * Math.PI) / 180;
  const longitudeDelta = ((atmLongitude - longitude) * Math.PI) / 180;
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(latitudeRadians) *
      Math.cos(atmLatitudeRadians) *
      Math.sin(longitudeDelta / 2) ** 2;

  return Math.round(
    earthRadius *
      2 *
      Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine)),
  );
}

function getValidPhotoCount(
  photos: Array<JobPhoto | null> | undefined,
  photoType: JobPhotoType,
) {
  return (photos ?? []).filter(
    (photo) =>
      photo?.photoType === photoType &&
      typeof photo.url === "string" &&
      photo.url.length > 0,
  ).length;
}

function getFileId(file: File) {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

function isAmbiguousUploadError(error: unknown) {
  return isAxiosError(error) && !error.response;
}

function BeforePhotoSlot({
  number,
  photo,
  pendingPhoto,
  pendingStatus = "idle",
  progress,
  disabled,
  onRemove,
  onReplace,
  t,
}: {
  number: number;
  photo?: JobPhoto;
  pendingPhoto?: PendingPhoto;
  pendingStatus?: PendingUploadStatus;
  progress?: number;
  disabled: boolean;
  onRemove?: () => void;
  onReplace?: () => void;
  t: ReturnType<typeof useEmployeeLanguage>["t"];
}) {
  const label = t("Before photo {number}", { number });
  const image = photo?.thumbnailUrl || photo?.url || pendingPhoto?.previewUrl;

  return (
    <li
      className={`@container min-w-0 list-none overflow-hidden rounded-2xl border bg-card ${
        photo
          ? "border-emerald-600/30"
          : pendingPhoto
            ? "border-primary/30"
            : "border-dashed"
      }`}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <h3 className="min-w-0 break-words text-sm font-semibold [overflow-wrap:anywhere]">
          {label}
        </h3>
        <span
          className={`shrink-0 rounded-full px-2 py-1 text-xs font-medium ${
            photo
              ? "bg-emerald-600/10 text-emerald-800 dark:text-emerald-300"
              : pendingPhoto
                ? "bg-primary/10 text-primary"
                : "bg-muted text-muted-foreground"
          }`}
          role="status"
        >
          {photo
            ? t("Uploaded and saved")
            : pendingPhoto
              ? t("Pending upload")
              : t("Photo required")}
        </span>
      </div>

      {image ? (
        <img
          src={image}
          alt={t("{type} photo {number}", {
            type: t("Before"),
            number,
          })}
          className="aspect-[4/3] w-full bg-muted object-cover"
        />
      ) : (
        <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 bg-blue-50 px-3 text-center text-sm text-slate-600 dark:bg-slate-900 dark:text-slate-300">
          <ImagePlus className="size-6 text-blue-600 dark:text-blue-300" aria-hidden="true" />
          <span>{t("Add a before-work photo")}</span>
        </div>
      )}

      {pendingPhoto && (
        <div className="space-y-2 p-3">
          <p className="truncate text-xs text-muted-foreground">
            {pendingPhoto.file.name}
          </p>
          {pendingStatus === "uploading" && (
            <p className="text-xs font-medium" role="status" aria-live="polite">
              {t("Uploading...")}
              {progress !== undefined ? ` ${progress}%` : ""}
            </p>
          )}
          {pendingStatus === "failed" && (
            <p className="text-xs font-medium text-destructive" role="status">
              {t("Upload failed and can be retried.")}
            </p>
          )}
          {pendingStatus === "verification" && (
            <p className="text-xs font-medium text-amber-700 dark:text-amber-300" role="status">
              {t("Photo upload requires verification before retrying.")}
            </p>
          )}
          {pendingStatus === "finalization-pending" && (
            <p className="text-xs font-medium text-amber-700 dark:text-amber-300" role="status">
              {t("Uploaded; finalization is pending.")}
            </p>
          )}
          {pendingStatus === "uploading" && progress !== undefined && (
            <div
              className="h-2 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-label={t("Uploading {progress}%", { progress })}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
            >
              <div
                className="h-full rounded-full bg-primary transition-[width]"
                style={{ width: `${progress}%` }}
              />
            </div>
          )}
          <div className="grid grid-cols-1 gap-2 @min-[15rem]:grid-cols-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11 w-full min-w-0 whitespace-normal px-2 text-xs leading-4"
              aria-label={t("Replace {type} photo {number}", {
                type: t("Before"),
                number,
              })}
              disabled={disabled}
              onClick={onReplace}
            >
              <Replace aria-hidden="true" />
              {t("Replace")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11 w-full min-w-0 whitespace-normal px-2 text-xs leading-4"
              aria-label={t("Remove {filename}", {
                filename: pendingPhoto.file.name,
              })}
              disabled={disabled}
              onClick={onRemove}
            >
              <Trash2 aria-hidden="true" />
              {t("Remove")}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

function AfterPhotoSlot({
  number,
  photo,
  pendingPhoto,
  pendingStatus = "idle",
  progress,
  disabled,
  onRemove,
  onReplace,
  t,
}: {
  number: number;
  photo?: JobPhoto;
  pendingPhoto?: PendingPhoto;
  pendingStatus?: PendingUploadStatus;
  progress?: number;
  disabled: boolean;
  onRemove?: () => void;
  onReplace?: () => void;
  t: ReturnType<typeof useEmployeeLanguage>["t"];
}) {
  const label = t("After photo {number}", { number });
  const image = photo?.thumbnailUrl || photo?.url || pendingPhoto?.previewUrl;

  return (
    <li
      className={`@container min-w-0 list-none overflow-hidden rounded-2xl border bg-card ${
        photo
          ? "border-emerald-600/30"
          : pendingPhoto
            ? "border-primary/30"
            : "border-dashed"
      }`}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <h3 className="min-w-0 break-words text-sm font-semibold [overflow-wrap:anywhere]">
          {label}
        </h3>
        <span
          className={`shrink-0 rounded-full px-2 py-1 text-xs font-medium ${
            photo
              ? "bg-emerald-600/10 text-emerald-800 dark:text-emerald-300"
              : pendingPhoto
                ? "bg-primary/10 text-primary"
                : "bg-muted text-muted-foreground"
          }`}
          role="status"
        >
          {photo
            ? t("Uploaded and saved")
            : pendingPhoto
              ? t("Pending upload")
              : t("Photo required")}
        </span>
      </div>

      {image ? (
        <img
          src={image}
          alt={t("{type} photo {number}", { type: t("After"), number })}
          className="aspect-[4/3] w-full bg-muted object-cover"
        />
      ) : (
        <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 bg-blue-50 px-3 text-center text-sm text-slate-600 dark:bg-slate-900 dark:text-slate-300">
          <ImagePlus className="size-6 text-blue-600 dark:text-blue-300" aria-hidden="true" />
          <span>{t("Add an after-work photo")}</span>
        </div>
      )}

      {pendingPhoto && (
        <div className="space-y-2 p-3">
          <p className="truncate text-xs text-muted-foreground">
            {pendingPhoto.file.name}
          </p>
          {pendingStatus === "uploading" && (
            <p className="text-xs font-medium" role="status" aria-live="polite">
              {t("Uploading...")}
              {progress !== undefined ? ` ${progress}%` : ""}
            </p>
          )}
          {pendingStatus === "failed" && (
            <p className="text-xs font-medium text-destructive" role="status">
              {t("Upload failed and can be retried.")}
            </p>
          )}
          {pendingStatus === "verification" && (
            <p className="text-xs font-medium text-amber-700 dark:text-amber-300" role="status">
              {t("Photo upload requires verification before retrying.")}
            </p>
          )}
          {pendingStatus === "finalization-pending" && (
            <p className="text-xs font-medium text-amber-700 dark:text-amber-300" role="status">
              {t("Uploaded; finalization is pending.")}
            </p>
          )}
          {pendingStatus === "uploading" && progress !== undefined && (
            <div
              className="h-2 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-label={t("Uploading {progress}%", { progress })}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
            >
              <div
                className="h-full rounded-full bg-primary transition-[width]"
                style={{ width: `${progress}%` }}
              />
            </div>
          )}
          <div className="grid grid-cols-1 gap-2 @min-[15rem]:grid-cols-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11 w-full min-w-0 whitespace-normal px-2 text-xs leading-4"
              aria-label={t("Replace {type} photo {number}", {
                type: t("After"),
                number,
              })}
              disabled={disabled}
              onClick={onReplace}
            >
              <Replace aria-hidden="true" />
              {t("Replace")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11 w-full min-w-0 whitespace-normal px-2 text-xs leading-4"
              aria-label={t("Remove {filename}", {
                filename: pendingPhoto.file.name,
              })}
              disabled={disabled}
              onClick={onRemove}
            >
              <Trash2 aria-hidden="true" />
              {t("Remove")}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

interface EmployeeFieldWorkPanelProps {
  job: Job;
  resetCompletionContextOnJobChange?: boolean;
  workDescription?: ReactNode;
  materials?: ReactNode;
  additionalWorkers?: ReactNode;
  onPendingSelectionChange?: (hasPendingSelection: boolean) => void;
  enableWizard?: boolean;
  onRequestHold?: () => void;
  holdDisabled?: boolean;
  holdPending?: boolean;
}

export default function EmployeeFieldWorkPanel(
  props: EmployeeFieldWorkPanelProps,
) {
  return <EmployeeFieldWorkPanelForJob key={props.job._id} {...props} />;
}

function EmployeeFieldWorkPanelForJob({
  job,
  resetCompletionContextOnJobChange = false,
  workDescription,
  materials,
  additionalWorkers,
  onPendingSelectionChange,
  enableWizard = false,
  onRequestHold,
  holdDisabled = true,
  holdPending = false,
}: EmployeeFieldWorkPanelProps) {
  const { t, language } = useEmployeeLanguage();
  const queryClient = useQueryClient();
  const [gps, setGps] = useState<GpsPosition | null>(null);
  const [gpsVerifiedForWorkflow, setGpsVerifiedForWorkflow] = useState(false);
  const [, setGpsFreshnessTick] = useState(0);
  const [gpsError, setGpsError] = useState("");
  const [branchTaskConflict, setBranchTaskConflict] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [selectedPhotos, setSelectedPhotos] =
    useState<PhotoSelection>(EMPTY_SELECTION);
  const selectedPhotosRef = useRef<PhotoSelection>(EMPTY_SELECTION);
  const [uploadErrors, setUploadErrors] = useState<
    Record<JobPhotoType, string>
  >({ before: "", after: "" });
  const [activeUpload, setActiveUpload] = useState<{
    photoType: JobPhotoType;
    photoId: string;
    persistedCount: number;
    progress?: number;
  } | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const uploadLockRef = useRef(false);
  const [pendingUploadStatuses, setPendingUploadStatuses] = useState<
    Record<string, PendingUploadStatus>
  >({});
  const [pendingIntentRecords, setPendingIntentRecords] = useState<
    PendingJobPhotoUpload[]
  >([]);
  const [preparingPhotoType, setPreparingPhotoType] =
    useState<JobPhotoType | null>(null);
  const preparationLockRef = useRef(false);
  const preparationAbortRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);
  const [isCompleteDialogOpen, setIsCompleteDialogOpen] = useState(false);
  const [isVerifyingCompletionGps, setIsVerifyingCompletionGps] =
    useState(false);
  const [completionGpsError, setCompletionGpsError] = useState("");
  const completionLockRef = useRef(false);
  const [actualCleanerType, setActualCleanerType] = useState<
    ActualCleanerType | ""
  >("");
  const [outsourcedCleanerName, setOutsourcedCleanerName] = useState("");
  const [cleanerValidationError, setCleanerValidationError] = useState<
    "type" | "name" | null
  >(null);
  const gpsCaptureJobIdRef = useRef(job._id);
  const cameraInputRefs = useRef<Record<JobPhotoType, HTMLInputElement | null>>(
    { before: null, after: null },
  );
  const pickerInputRefs = useRef<Record<JobPhotoType, HTMLInputElement | null>>(
    { before: null, after: null },
  );
  const replaceInputRefs = useRef<
    Record<JobPhotoType, HTMLInputElement | null>
  >({ before: null, after: null });
  const replaceTargetRef = useRef<{
    photoType: JobPhotoType;
    id: string;
  } | null>(null);
  const uploadMutation = useUploadJobPhoto();
  const finalizeMutation = useFinalizeJobPhoto();
  const completeMutation = useCompleteJob();
  const materialUsageQuery = useJobMaterialUsage(job._id);
  const locationRequestMutation = useSubmitATMLocationRequest();
  const [branchSubmissionConfirmed, setBranchSubmissionConfirmed] =
    useState(false);
  const finalizationCoordinatorRef = useRef(
    createFinalizationRetryCoordinator(),
  );
  const [finalizingIntentId, setFinalizingIntentId] = useState<string | null>(
    null,
  );

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      preparationAbortRef.current?.abort();
      Object.values(selectedPhotosRef.current)
        .flat()
        .forEach((photo) => {
          URL.revokeObjectURL(photo.previewUrl);
        });
      onPendingSelectionChange?.(false);
    };
  }, [onPendingSelectionChange]);

  useLayoutEffect(() => {
    if (!resetCompletionContextOnJobChange) return;
    if (gpsCaptureJobIdRef.current === job._id) return;
    gpsCaptureJobIdRef.current = job._id;
    setGps(null);
    setGpsVerifiedForWorkflow(false);
    setGpsError("");
    setIsLocating(false);
    setIsCompleteDialogOpen(false);
    setIsVerifyingCompletionGps(false);
    setCompletionGpsError("");
    completionLockRef.current = false;
    setActualCleanerType("");
    setOutsourcedCleanerName("");
    setCleanerValidationError(null);
  }, [job._id, resetCompletionContextOnJobChange]);

  useEffect(() => {
    if (!gps) return;
    const freshness = getGpsCaptureFreshness(gps.capturedAtMs);
    if (freshness !== "fresh") return;

    const timeUntilStale =
      gps.capturedAtMs + GPS_CAPTURE_MAX_AGE_MS - Date.now() + 1;
    const timeout = window.setTimeout(
      () => setGpsFreshnessTick((tick) => tick + 1),
      Math.max(0, timeUntilStale),
    );
    return () => window.clearTimeout(timeout);
  }, [gps]);

  const gpsFreshness = gps
    ? getGpsCaptureFreshness(gps.capturedAtMs)
    : "invalid";

  useEffect(() => {
    let active = true;
    void getPendingJobPhotoUploads(job._id)
      .then((records) => {
        if (active) {
          setPendingIntentRecords(
            Array.from(
              new Map(records.map((record) => [record.clientPhotoId, record])).values(),
            ),
          );
        }
      })
      .catch(() => {
        if (active) setPendingIntentRecords([]);
      });
    return () => {
      active = false;
    };
  }, [job._id]);

  const finalizePendingIntent = useCallback(async (
    uploadIntentId: string,
    photoType?: JobPhotoType,
    photoId?: string,
    retry = false,
  ) => {
    const coordinator = finalizationCoordinatorRef.current;
    if (coordinator.isLocked()) return false;
    if (isMountedRef.current) setFinalizingIntentId(uploadIntentId);
    try {
      const attempt = (intentId: string) =>
        finalizeMutation.mutateAsync({
          jobId: job._id,
          uploadIntentId: intentId,
        });
      const finalized = retry
        ? await coordinator.retry(uploadIntentId, attempt)
        : await coordinator.run(uploadIntentId, attempt);
      if (!finalized) return false;
      if (isMountedRef.current) {
        setPendingIntentRecords((current) =>
          current.filter((record) => record.uploadIntentId !== uploadIntentId),
        );
        if (photoId && photoType) {
          setPendingUploadStatuses((current) => ({
            ...current,
            [photoId]: "uploaded",
          }));
        }
      }
      return finalized;
    } finally {
      if (isMountedRef.current) setFinalizingIntentId(null);
    }
  }, [finalizeMutation, job._id]);

  const retryPendingFinalization = useCallback(
    (record: PendingJobPhotoUpload) => {
      if (
        record.state !== "uploaded" ||
        finalizationCoordinatorRef.current.isLocked()
      ) {
        return;
      }
      void finalizePendingIntent(record.uploadIntentId, undefined, undefined, true);
    },
    [finalizePendingIntent],
  );

  useEffect(() => {
    let active = true;
    const records = pendingIntentRecords.filter(
      (record) =>
        record.state === "uploaded" &&
        !finalizationCoordinatorRef.current.hasAttempted(record.uploadIntentId),
    );
    void (async () => {
      for (const record of records) {
        if (!active) break;
        finalizationCoordinatorRef.current.markAttempted(record.uploadIntentId);
        try {
          await finalizePendingIntent(record.uploadIntentId);
        } catch {
          // Keep the uploaded intent visible for a later explicit retry.
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [finalizePendingIntent, job._id, pendingIntentRecords]);

  const atm = typeof job.atmId === "object" && job.atmId ? job.atmId : null;
  const targetDetails = getEmployeeJobTargetDetails(job);
  const gpsTargetResolution = getEmployeeJobGpsTarget(job);
  const gpsTarget = gpsTargetResolution.target;
  const isBranchJob = targetDetails.type === "BRANCH";
  const branchId =
    typeof job.branchId === "string" ? job.branchId : job.branchId?._id;
  const branchJobRequestsQuery = useQuery({
    queryKey: ["branch-job-location-requests", job._id],
    queryFn: () =>
      getATMLocationRequests({
        targetType: "BRANCH",
        jobId: job._id,
        page: 1,
        limit: 20,
      }),
    enabled: isBranchJob && gpsTargetResolution.locationUnconfigured === true,
    refetchOnWindowFocus: true,
  });
  const latestBranchJobRequest =
    branchJobRequestsQuery.data?.requests[0] ?? null;
  const branchRequestPending = latestBranchJobRequest?.status === "PENDING";
  const branchRequestRejected = latestBranchJobRequest?.status === "REJECTED";
  const targetAtm = isBranchJob ? null : atm;
  const complaint =
    typeof job.complaintId === "object" && job.complaintId
      ? job.complaintId
      : null;
  const targetLocationDetails = targetAtm
    ? [targetAtm.locationName, targetAtm.bank, targetAtm.address]
    : [
        targetDetails.identity,
        targetDetails.bankName,
        targetDetails.address,
        targetDetails.city,
      ];
  const isCleaningJob =
    job.recurringMaintenance?.source === "RECURRING" &&
    (job.recurringMaintenance.maintenanceType === "DAILY_CLEANING" ||
      job.recurringMaintenance.maintenanceType === "WEEKLY_MOPPING");
  const persistedCounts: PhotoCounts = {
    before: getValidPhotoCount(job.beforePhotos, "before"),
    after: getValidPhotoCount(job.afterPhotos, "after"),
  };
  const photoTypes: Array<{
    type: JobPhotoType;
    title: EmployeeTranslationKey;
  }> = [
    { type: "before", title: "Before photos" },
    { type: "after", title: "After photos" },
  ];
  const evidenceComplete = photoTypes.every(
    ({ type }) => persistedCounts[type] >= REQUIRED_PHOTOS_PER_TYPE,
  );
  const recordedMaterials = materialUsageQuery.data ?? [];
  const recordedAdditionalWorkers = job.additionalWorkers ?? [];
  const distance =
    gps && gpsTarget
      ? calculateDistanceMeters(
          gps.latitude,
          gps.longitude,
          gpsTarget.latitude,
          gpsTarget.longitude,
        )
      : null;
  const withinRadius = distance !== null && distance <= 20;
  const canComplete = Boolean(
    evidenceComplete && !isUploading,
  );
  const gpsStepStatus = getEmployeeGpsWorkflowStatus({
    hasTargetCoordinates: Boolean(gpsTarget),
    hasCapture: Boolean(gps),
    isFresh:
      gps !== null &&
      gpsFreshness === "fresh" &&
      isGpsCaptureFresh(gps.capturedAtMs),
    distance,
    isLocating,
    hasError: Boolean(gpsError || gpsTargetResolution.error),
    isVerified: gpsVerifiedForWorkflow,
  });
  const gpsReady = gpsStepStatus === "completed";
  const cleaningDetailsMissing =
    isCleaningJob &&
    (!actualCleanerType ||
      (actualCleanerType === "OUTSOURCED" && !outsourcedCleanerName.trim()));
  const isPreparing = preparingPhotoType !== null;
  const hasPendingUploadIssue = (type: JobPhotoType) =>
    pendingIntentRecords.some(
      (record) =>
        record.photoType === type &&
        (record.state === "failed" || record.state === "quarantined"),
    );
  const getPhotoStepStatus = (type: JobPhotoType) => {
    if (persistedCounts[type] >= REQUIRED_PHOTOS_PER_TYPE) return "completed";
    if (uploadErrors[type] || hasPendingUploadIssue(type)) {
      return "needs-attention";
    }
    if (
      persistedCounts[type] > 0 ||
      selectedPhotos[type].length > 0 ||
      preparingPhotoType === type ||
      activeUpload?.photoType === type
    ) {
      return "in-progress";
    }
    return "not-started";
  };
  const workflowSteps: EmployeeWorkflowWizardStep[] = [
    { id: "gps", label: "GPS Verification", status: gpsStepStatus },
    {
      id: "before",
      label: "Before Maintenance Photos",
      status: getPhotoStepStatus("before"),
    },
    { id: "work", label: "Maintenance Work", status: "in-progress" },
    {
      id: "after",
      label: "After Maintenance Photos",
      status: getPhotoStepStatus("after"),
    },
    {
      id: "review",
      label: "Review & Complete",
      status:
        canComplete && !cleaningDetailsMissing
          ? "in-progress"
          : "needs-attention",
    },
  ];
  const navigationLocked =
    isUploading || isPreparing || finalizingIntentId !== null;
  const completionActionDisabled =
    navigationLocked ||
    !evidenceComplete ||
    isUploading ||
    pendingIntentRecords.length > 0;
  const completionDisabledMessage = isUploading
    ? "Photo upload is in progress."
    : isPreparing || finalizingIntentId !== null
      ? "Wait for photo processing to finish before completing this job."
    : pendingIntentRecords.length > 0
      ? "Some uploaded photos are awaiting finalization."
      : !evidenceComplete
        ? "Save all three Before and After photos before completing this job."
        : undefined;

  const replaceSelection = (
    photoType: JobPhotoType,
    nextPhotos: PendingPhoto[],
  ) => {
    const current = selectedPhotosRef.current;
    const next = { ...current, [photoType]: nextPhotos };
    const retainedIds = new Set(
      Object.values(next)
        .flat()
        .map((photo) => photo.id),
    );
    Object.values(current)
      .flat()
      .filter((photo) => !retainedIds.has(photo.id))
      .forEach((photo) => URL.revokeObjectURL(photo.previewUrl));
    selectedPhotosRef.current = next;
    setSelectedPhotos(next);
    if (isMountedRef.current) {
      onPendingSelectionChange?.(
        Object.values(next).some((photos) => photos.length > 0),
      );
    }
  };

  const removeFinalizedPhoto = (photoType: JobPhotoType, photoId: string) => {
    if (!isMountedRef.current) return;
    replaceSelection(
      photoType,
      selectedPhotosRef.current[photoType].filter(
        (photo) => photo.id !== photoId,
      ),
    );
    setPendingUploadStatuses((current) => {
      if (!(photoId in current)) return current;
      const next = { ...current };
      delete next[photoId];
      return next;
    });
  };

  const handleFileSelection = async (
    photoType: JobPhotoType,
    event: ChangeEvent<HTMLInputElement>,
    replace = false,
  ) => {
    const selectedFiles = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (selectedFiles.length === 0) return;

    const target = replace ? replaceTargetRef.current : null;
    if (replace || replaceTargetRef.current) replaceTargetRef.current = null;
    const isReplace = target?.photoType === photoType;
    if (preparationLockRef.current) return;
    const currentSelection = selectedPhotosRef.current[photoType];
    const persistedCount = persistedCounts[photoType];
    const availableSlots = Math.max(
      0,
      REQUIRED_PHOTOS_PER_TYPE - persistedCount - currentSelection.length,
    );
    const issues: string[] = [];
    const validFiles: File[] = [];

    for (const file of selectedFiles) {
      if (!ALLOWED_FILE_TYPES.has(file.type)) {
        issues.push(
          t("{filename}: use a JPEG, PNG, or WebP image.", {
            filename: file.name,
          }),
        );
      } else {
        validFiles.push(file);
      }
    }

    if (isReplace && !validFiles[0]) {
      if (issues.length > 0) toast.error(issues.join(" "));
      return;
    }
    if (!isReplace && validFiles.length === 0) {
      if (issues.length > 0) toast.error(issues.join(" "));
      return;
    }
    if (isReplace && validFiles.length > 1) {
      issues.push(t("Only the first valid image was used to replace this photo."));
    }

    preparationLockRef.current = true;
    const preparationController = new AbortController();
    preparationAbortRef.current = preparationController;
    setPreparingPhotoType(photoType);
    const filesToPrepare = isReplace ? validFiles.slice(0, 1) : validFiles;
    const accepted: PendingPhoto[] = [];
    const fingerprints = new Set(currentSelection.map((photo) => photo.id));
    let selectionCommitted = false;

    try {
      for (const [index, file] of filesToPrepare.entries()) {
        if (preparationController.signal.aborted || !isMountedRef.current) {
          break;
        }
        if (!isReplace && accepted.length >= availableSlots) {
          issues.push(
            t(
              "{count} selected {type} photo(s) were not added; only {slots} more can be selected.",
              {
                count: validFiles.length - index,
                type: t(photoType === "before" ? "Before" : "After"),
                slots: availableSlots,
              },
            ),
          );
          break;
        }

        try {
          const preparedFile = await prepareImageForUpload(file, {
            signal: preparationController.signal,
          });
          if (
            !isMountedRef.current ||
            preparationController.signal.aborted
          ) {
            break;
          }
          if (preparedFile.size > MAX_FILE_SIZE) {
            issues.push(
              t("{filename}: maximum file size is 5 MB.", {
                filename: file.name,
              }),
            );
            continue;
          }
          const id = getFileId(preparedFile);
          const duplicate = fingerprints.has(id);
          if (duplicate && (!isReplace || id !== target?.id)) {
            issues.push(
              t("{filename}: this file is already selected.", {
                filename: file.name,
              }),
            );
            continue;
          }
          fingerprints.add(id);
          accepted.push({
            id,
            clientPhotoId: crypto.randomUUID(),
            file: preparedFile,
            photoType,
            previewUrl: URL.createObjectURL(preparedFile),
          });
        } catch {
          if (preparationController.signal.aborted || !isMountedRef.current) {
            break;
          }
          issues.push(
            t("{filename}: The selected image could not be prepared for upload.", {
              filename: file.name,
            }),
          );
        }
      }

      if (isMountedRef.current && !preparationController.signal.aborted) {
        if (isReplace && accepted[0] && target) {
          replaceSelection(
            photoType,
            currentSelection.map((photo) =>
              photo.id === target.id ? accepted[0] : photo,
            ),
          );
          selectionCommitted = true;
        } else if (!isReplace && accepted.length > 0) {
          replaceSelection(photoType, [...currentSelection, ...accepted]);
          selectionCommitted = true;
        }
      }
    } finally {
      if (!selectionCommitted) {
        accepted.forEach((photo) => URL.revokeObjectURL(photo.previewUrl));
      }
      if (isMountedRef.current) {
        setPreparingPhotoType(null);
        if (issues.length > 0) toast.error(issues.join(" "));
        setUploadErrors((current) => ({ ...current, [photoType]: "" }));
      }
      if (preparationAbortRef.current === preparationController) {
        preparationAbortRef.current = null;
      }
      preparationLockRef.current = false;
    }
  };

  const removeSelectedPhoto = (photoType: JobPhotoType, id: string) => {
    replaceSelection(
      photoType,
      selectedPhotosRef.current[photoType].filter((photo) => photo.id !== id),
    );
    setUploadErrors((current) => ({ ...current, [photoType]: "" }));
  };

  const startReplacingPhoto = (photoType: JobPhotoType, id: string) => {
    replaceTargetRef.current = { photoType, id };
    replaceInputRefs.current[photoType]?.click();
  };

  const acquireLocation = () => {
    setGpsError("");
    setGps(null);
    setGpsVerifiedForWorkflow(false);
    setBranchSubmissionConfirmed(false);
    setBranchTaskConflict(false);
    if (
      isBranchJob &&
      !gpsTarget &&
      gpsTargetResolution.locationUnconfigured !== true
    ) {
      setGpsError(
        t(
          gpsTargetResolution.error ??
            "Branch location could not be verified. Verify the linked Branch in Branch Master.",
        ),
      );
      return;
    }
    if (!navigator.geolocation) {
      setGpsError(t("This browser does not support location services."));
      return;
    }

    setIsLocating(true);
    const captureJobId = job._id;
    const finishCapture = (position: GeolocationPosition) => {
      if (
        !isMountedRef.current ||
        gpsCaptureJobIdRef.current !== captureJobId
      ) {
        return;
      }
      const capturedGps: GpsPosition = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          capturedAtMs: position.timestamp,
      };
      setGps(capturedGps);
      if (
        !Number.isFinite(capturedGps.latitude) ||
        capturedGps.latitude < -90 ||
        capturedGps.latitude > 90 ||
        !Number.isFinite(capturedGps.longitude) ||
        capturedGps.longitude < -180 ||
        capturedGps.longitude > 180 ||
        !Number.isFinite(capturedGps.accuracy) ||
        capturedGps.accuracy < 0
      ) {
        setGpsError(t("GPS coordinates could not be verified. Please retry."));
        setIsLocating(false);
        return;
      }

      const freshness = getGpsCaptureFreshness(capturedGps.capturedAtMs);
      if (freshness !== "fresh") {
        setGpsError(
          t(
            freshness === "stale"
              ? "GPS location is older than 2 minutes. Capture GPS again before completing the job."
              : "GPS capture timestamp is invalid. Capture GPS again before completing the job.",
          ),
        );
        setIsLocating(false);
        return;
      }

      if (!gpsTarget) {
        setIsLocating(false);
        return;
      }

      const capturedDistance = calculateDistanceMeters(
        capturedGps.latitude,
        capturedGps.longitude,
        gpsTarget.latitude,
        gpsTarget.longitude,
      );
      if (capturedDistance > 20) {
        setGpsError(
          getOutsideRadiusMessage(capturedDistance, gpsTarget.targetType, t),
        );
        setIsLocating(false);
        return;
      }

      setGpsVerifiedForWorkflow(true);
      setIsLocating(false);
      toast.success(t("Location verified successfully."));
    };

    try {
      navigator.geolocation.getCurrentPosition(
        finishCapture,
        (error) => {
          if (
            !isMountedRef.current ||
            gpsCaptureJobIdRef.current !== captureJobId
          ) {
            return;
          }
          setGpsError(getGeolocationError(error, t));
          setIsLocating(false);
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
      );
    } catch {
      if (
        isMountedRef.current &&
        gpsCaptureJobIdRef.current === captureJobId
      ) {
        setGpsError(t("Could not get your location. Please retry."));
        setIsLocating(false);
      }
    }
  };

  const submitCurrentLocationForReview = () => {
    if (
      !atm ||
      !canSubmitEmployeeATMLocationRequest(atm) ||
      !gps ||
      locationRequestMutation.isPending
    ) {
      return;
    }
    if (!isAcceptableATMLocationRequestAccuracy(gps.accuracy)) {
      setGpsError(
        t(
          "GPS accuracy must be 50 meters or better. Retry GPS capture in a clearer area before submitting the location request.",
        ),
      );
      return;
    }

    void locationRequestMutation
      .mutateAsync({
        atmId: atm._id,
        latitude: gps.latitude,
        longitude: gps.longitude,
        accuracy: gps.accuracy,
        inputSource: "GPS",
      })
      .then(() =>
        toast.success(t("ATM location request submitted for review.")),
      )
      .catch((error) => {
        if (isAxiosError(error) && error.response?.status === 403) {
          toast.error(
            t(
              "You are not assigned to this ATM. Ask an administrator to assign this ATM to you.",
            ),
          );
          return;
        }
        toast.error(getApiErrorMessage(error, t, language));
      });
  };

  const submitBranchJobLocationForReview = async () => {
    if (
      !branchId ||
      !isBranchJob ||
      gpsTargetResolution.locationUnconfigured !== true ||
      !gps ||
      !branchSubmissionConfirmed ||
      branchRequestPending ||
      locationRequestMutation.isPending
    ) {
      return;
    }
    if (!isAcceptableATMLocationRequestAccuracy(gps.accuracy)) {
      setGpsError(
        t(
          "GPS accuracy must be 50 meters or better. Retry GPS capture in a clearer area before submitting the location request.",
        ),
      );
      return;
    }
    if (
      !isGpsCaptureFresh(gps.capturedAtMs) ||
      !Number.isFinite(gps.latitude) ||
      gps.latitude < -90 ||
      gps.latitude > 90 ||
      !Number.isFinite(gps.longitude) ||
      gps.longitude < -180 ||
      gps.longitude > 180
    ) {
      setGpsError(t("Capture a fresh, valid GPS location before submitting."));
      return;
    }
    setGpsError("");
    setBranchTaskConflict(false);
    try {
      await locationRequestMutation.mutateAsync({
        targetType: "BRANCH",
        branchId,
        jobId: job._id,
        latitude: gps.latitude,
        longitude: gps.longitude,
        accuracy: gps.accuracy,
        capturedAt: new Date(gps.capturedAtMs).toISOString(),
        inputSource: "GPS",
      });
      setBranchSubmissionConfirmed(false);
      await queryClient.invalidateQueries({
        queryKey: ["branch-job-location-requests", job._id],
      });
      toast.success(t("Branch location request submitted for Admin approval."));
    } catch (error) {
      const message = isAxiosError<{ message?: string }>(error)
        ? error.response?.data?.message
        : undefined;
      if (message === "Continue this proposal through your active Location Task") {
        setBranchTaskConflict(true);
        setGpsError(
          t("Continue through your assigned Location Task in Location Tasks."),
        );
      } else if (message === "A Location Task is already active for this Branch") {
        setBranchTaskConflict(false);
        setGpsError(t("A Location Task is already active for this Branch."));
      } else {
        setGpsError(getApiErrorMessage(error, t, language));
      }
    }
  };

  const uploadSelectedPhotos = async (type: JobPhotoType) => {
    if (uploadLockRef.current || evidenceComplete) return;

    try {
      const result = await withPhotoUploadLock(
        uploadLockRef,
        setIsUploading,
        async () => {
          setUploadErrors((current) => ({ ...current, [type]: "" }));
          const eligiblePhotos = getEligiblePhotoUploads(
            selectedPhotosRef.current[type],
            pendingUploadStatuses,
          );
          const queueResult = await processPhotoUploadQueue({
            photos: eligiblePhotos,
            requiredCount: REQUIRED_PHOTOS_PER_TYPE,
            getSavedCount: () => {
              const currentJob =
                queryClient.getQueryData<Job>(["job", job._id]) ?? job;
              return Math.max(
                persistedCounts[type],
                getValidPhotoCount(
                  type === "before"
                    ? currentJob.beforePhotos
                    : currentJob.afterPhotos,
                  type,
                ),
              );
            },
            processPhoto: async (pendingPhoto) => {
              const currentJob =
                queryClient.getQueryData<Job>(["job", job._id]) ?? job;
              const currentCount = Math.max(
                persistedCounts[type],
                getValidPhotoCount(
                  type === "before"
                    ? currentJob.beforePhotos
                    : currentJob.afterPhotos,
                  type,
                ),
              );
              setPendingUploadStatuses((current) => ({
                ...current,
                [pendingPhoto.id]: "uploading",
              }));
              setActiveUpload({
                photoType: type,
                photoId: pendingPhoto.id,
                persistedCount: currentCount,
              });

              try {
                const response = await uploadMutation.mutateAsync({
                  jobId: job._id,
                  files: [pendingPhoto.file],
                  photoType: type,
                  clientPhotoId: pendingPhoto.clientPhotoId,
                  onProgress: (progress) =>
                    setActiveUpload((current) =>
                      current?.photoId === pendingPhoto.id
                        ? {
                            ...current,
                            progress,
                          }
                        : current,
                    ),
                });
                if (
                  !["uploaded", "finalized"].includes(response.status) ||
                  response.clientPhotoId !== pendingPhoto.clientPhotoId ||
                  !response.uploadIntentId ||
                  (response.status === "uploaded" &&
                    response.finalizationPending !== true) ||
                  (response.status === "finalized" &&
                    response.finalizationPending !== false)
                ) {
                  throw new Error(
                    t(
                      "The server could not confirm the uploaded {type} photo. Verify the upload before retrying.",
                      {
                        type: t(type === "before" ? "Before" : "After"),
                      },
                    ),
                  );
                }

                setPendingUploadStatuses((current) => ({
                  ...current,
                  [pendingPhoto.id]:
                    response.status === "finalized"
                      ? "uploaded"
                      : "finalization-pending",
                }));
                if (response.status === "finalized") {
                  setPendingIntentRecords((current) =>
                    current.filter(
                      (record) =>
                        record.uploadIntentId !== response.uploadIntentId,
                    ),
                  );
                  removeFinalizedPhoto(type, pendingPhoto.id);
                  return "uploaded";
                }

                const finalized = await finalizePendingIntent(
                  response.uploadIntentId,
                  type,
                  pendingPhoto.id,
                );
                if (finalized) {
                  removeFinalizedPhoto(type, pendingPhoto.id);
                }
                return finalized ? "uploaded" : "finalization-pending";
              } catch (error) {
                const ambiguous =
                  isAmbiguousUploadError(error) ||
                  (error instanceof Error &&
                    error.message.includes("could not confirm"));
                setPendingUploadStatuses((current) => ({
                  ...current,
                  [pendingPhoto.id]: ambiguous ? "verification" : "failed",
                }));
                const message = ambiguous
                  ? t("Photo upload response was not confirmed. Verify the saved photo before retrying.")
                  : getApiErrorMessage(error, t, language);
                setUploadErrors((current) => ({ ...current, [type]: message }));
                throw error;
              } finally {
                setActiveUpload(null);
              }
            },
          });

          if (queueResult.failure) {
            const { error } = queueResult.failure;
            const ambiguous =
              isAmbiguousUploadError(error) ||
              (error instanceof Error &&
                error.message.includes("could not confirm"));
            const message = ambiguous
              ? t("Photo upload response was not confirmed. Verify the saved photo before retrying.")
              : getApiErrorMessage(error, t, language);
            if (isMountedRef.current) toast.error(message);
          } else if (
            queueResult.finalizationPendingCount > 0 ||
            queueResult.uploadedCount > 0
          ) {
            if (isMountedRef.current) {
              toast.success(
                queueResult.finalizationPendingCount > 0
                  ? t("{type} photo uploaded; finalization is pending.", {
                      type: t(type === "before" ? "Before" : "After"),
                    })
                  : t("{type} photos uploaded successfully.", {
                      type: t(type === "before" ? "Before" : "After"),
                    }),
              );
            }
          }
          return queueResult;
        },
      );
      if (!result) return;
    } catch (error) {
      if (!isMountedRef.current) return;
      const message = getApiErrorMessage(error, t, language);
      setActiveUpload(null);
      setUploadErrors((current) => ({ ...current, [type]: message }));
      toast.error(message);
    }
  };

  const completeJob = async () => {
    if (
      completionLockRef.current ||
      completeMutation.isPending ||
      !evidenceComplete ||
      isUploading ||
      pendingIntentRecords.length > 0
    ) {
      return;
    }
    if (isCleaningJob && !actualCleanerType) {
      setCleanerValidationError("type");
      return;
    }
    if (
      isCleaningJob &&
      actualCleanerType === "OUTSOURCED" &&
      !outsourcedCleanerName.trim()
    ) {
      setCleanerValidationError("name");
      return;
    }

    const cleanerData: Pick<
      CompleteJobData,
      "actualCleanerType" | "outsourcedCleanerName"
    > =
      actualCleanerType === "INTERNAL"
        ? { actualCleanerType }
        : actualCleanerType === "OUTSOURCED"
          ? {
              actualCleanerType,
              outsourcedCleanerName: outsourcedCleanerName.trim(),
            }
          : {};
    const captureJobId = job._id;
    if (!gpsTarget) {
      const message = t(
        gpsTargetResolution.error ??
          (isBranchJob
            ? "Branch location could not be verified. Verify the linked Branch in Branch Master."
            : "ATM location is not configured. Contact an administrator before completing this job."),
      );
      setCompletionGpsError(message);
      setIsCompleteDialogOpen(false);
      toast.error(message);
      return;
    }
    if (!navigator.geolocation) {
      const message = t("This browser does not support location services.");
      setCompletionGpsError(message);
      setIsCompleteDialogOpen(false);
      toast.error(message);
      return;
    }

    completionLockRef.current = true;
    setIsVerifyingCompletionGps(true);
    setCompletionGpsError("");
    setGps(null);

    try {
      const position = await new Promise<GeolocationPosition>(
        (resolve, reject) => {
          try {
            navigator.geolocation.getCurrentPosition(
              resolve,
              (error) =>
                reject(
                  new CompletionGpsVerificationError(
                    getGeolocationError(error, t),
                  ),
                ),
              { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
            );
          } catch {
            reject(
              new CompletionGpsVerificationError(
                t("Could not get your location. Please retry."),
              ),
            );
          }
        },
      );
      if (
        !isMountedRef.current ||
        gpsCaptureJobIdRef.current !== captureJobId
      ) {
        return;
      }

      const freshGps: GpsPosition = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy,
        capturedAtMs: position.timestamp,
      };
      if (
        !Number.isFinite(freshGps.latitude) ||
        freshGps.latitude < -90 ||
        freshGps.latitude > 90 ||
        !Number.isFinite(freshGps.longitude) ||
        freshGps.longitude < -180 ||
        freshGps.longitude > 180 ||
        !Number.isFinite(freshGps.accuracy) ||
        freshGps.accuracy < 0
      ) {
        throw new CompletionGpsVerificationError(
          t("GPS coordinates could not be verified. Please retry."),
        );
      }
      const freshness = getGpsCaptureFreshness(freshGps.capturedAtMs);
      if (freshness !== "fresh") {
        throw new CompletionGpsVerificationError(
          t(
            freshness === "stale"
              ? "GPS location is older than 2 minutes. Capture GPS again before completing the job."
              : "GPS capture timestamp is invalid. Capture GPS again before completing the job.",
          ),
        );
      }
      const distanceFromTarget = calculateDistanceMeters(
        freshGps.latitude,
        freshGps.longitude,
        gpsTarget.latitude,
        gpsTarget.longitude,
      );
      if (distanceFromTarget > 20) {
        throw new CompletionGpsVerificationError(
          getOutsideRadiusMessage(
            distanceFromTarget,
            gpsTarget.targetType,
            t,
          ),
        );
      }

      setGps(freshGps);
      await completeMutation.mutateAsync({
        jobId: captureJobId,
        data: {
          gps: {
            latitude: freshGps.latitude,
            longitude: freshGps.longitude,
            accuracy: freshGps.accuracy,
            capturedAtMs: freshGps.capturedAtMs,
          },
          ...(isCleaningJob ? cleanerData : {}),
        },
      });
      if (
        !isMountedRef.current ||
        gpsCaptureJobIdRef.current !== captureJobId
      ) {
        return;
      }
      setIsCompleteDialogOpen(false);
      toast.success(t("Job completed successfully."));
    } catch (error) {
      if (
        !isMountedRef.current ||
        gpsCaptureJobIdRef.current !== captureJobId
      ) {
        return;
      }
      if (error instanceof CompletionGpsVerificationError) {
        setCompletionGpsError(error.message);
        setIsCompleteDialogOpen(false);
        toast.error(error.message);
      } else {
        toast.error(getApiErrorMessage(error, t, language));
      }
    } finally {
      if (
        isMountedRef.current &&
        gpsCaptureJobIdRef.current === captureJobId
      ) {
        completionLockRef.current = false;
        setIsVerifyingCompletionGps(false);
      }
    }
  };

  const renderBeforePhotoStep = () => {
    const type = "before";
    const selected = selectedPhotos.before;
    const persistedPhotos = (job.beforePhotos ?? []).filter(
      (photo): photo is JobPhoto =>
        Boolean(
          photo &&
            photo.photoType === "before" &&
            typeof photo.url === "string" &&
            photo.url.length > 0,
        ),
    );
    const persistedCount = persistedCounts.before;
    const canSelectMore =
      persistedCount + selected.length < MAX_PHOTOS_PER_TYPE;
    const currentUpload = activeUpload?.photoType === type;
    const pickerLabel = t("Before");

    return (
      <section
        id="employee-before-photos"
        aria-labelledby="employee-before-photos-title"
        className="scroll-mt-24 space-y-4 rounded-2xl border bg-card p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2
              id="employee-before-photos-title"
              className="text-lg font-semibold"
            >
              {t("Before Maintenance Photos")}
            </h2>
            <p className="break-words text-sm leading-6 text-muted-foreground [overflow-wrap:anywhere]">
              {isBranchJob
                ? t(
                    "Capture three clear photos of the Branch work area before work begins.",
                  )
                : t(
                    "Capture three clear photos of the full ATM before work begins.",
                  )}
            </p>
          </div>
        </div>

        <div className="flex min-w-0 items-center justify-between gap-3 rounded-2xl bg-[#0b2146] px-4 py-3 text-white">
          <div className="flex min-w-0 items-center gap-2.5">
            <Camera className="size-5 shrink-0 text-blue-300" aria-hidden="true" />
            <span className="min-w-0 break-words text-sm font-semibold tabular-nums [overflow-wrap:anywhere]">
              {t("{count} of {required} photos uploaded", {
                count: Math.min(REQUIRED_PHOTOS_PER_TYPE, persistedCount),
                required: REQUIRED_PHOTOS_PER_TYPE,
              })}
            </span>
          </div>
        </div>

        <div
          className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
          role="progressbar"
          aria-label={t("Before photo progress")}
          aria-valuemin={0}
          aria-valuemax={REQUIRED_PHOTOS_PER_TYPE}
          aria-valuenow={Math.min(REQUIRED_PHOTOS_PER_TYPE, persistedCount)}
        >
          <div
            className="h-full rounded-full bg-[#1261d8] transition-[width]"
            style={{
              width: `${Math.min(100, (persistedCount / REQUIRED_PHOTOS_PER_TYPE) * 100)}%`,
            }}
          />
        </div>

        <p className="rounded-xl bg-primary/5 p-3 text-sm leading-6 text-foreground">
          {isBranchJob
            ? t(
                "Make sure the relevant Branch equipment and work area are visible in each photo.",
              )
            : t("Make sure the full ATM is visible in each photo.")}
        </p>

        {persistedCount < REQUIRED_PHOTOS_PER_TYPE && (
          <>
            <input
              ref={(node) => {
                cameraInputRefs.current.before = node;
              }}
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              className="sr-only"
              aria-label={t("Take {type} photo", { type: pickerLabel })}
              disabled={!canSelectMore || isUploading || isPreparing}
              onChange={(event) => handleFileSelection(type, event)}
            />
            <input
              ref={(node) => {
                pickerInputRefs.current.before = node;
              }}
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              aria-label={t("Choose {type} photos", { type: pickerLabel })}
              disabled={!canSelectMore || isUploading || isPreparing}
              onChange={(event) => handleFileSelection(type, event)}
            />
            <input
              ref={(node) => {
                replaceInputRefs.current.before = node;
              }}
              type="file"
              accept="image/*"
              className="sr-only"
              aria-label={t("Replace a selected {type} photo", {
                type: pickerLabel,
              })}
              disabled={isUploading || isPreparing}
              onChange={(event) => handleFileSelection(type, event, true)}
            />
            <div className="flex flex-col gap-2 min-[480px]:flex-row">
              <Button
                type="button"
                variant="outline"
                className={employeeLanguageClasses(
                  language,
                  "min-h-11 w-full min-[480px]:w-auto",
                  "min-h-11 h-auto w-full whitespace-normal py-3 leading-5 min-[480px]:w-auto",
                )}
                disabled={!canSelectMore || isUploading || isPreparing}
                onClick={() => cameraInputRefs.current.before?.click()}
              >
                <Camera aria-hidden="true" />
                {t("Take photo")}
              </Button>
              <Button
                type="button"
                variant="outline"
                className={employeeLanguageClasses(
                  language,
                  "min-h-11 w-full min-[480px]:w-auto",
                  "min-h-11 h-auto w-full whitespace-normal py-3 leading-5 min-[480px]:w-auto",
                )}
                disabled={!canSelectMore || isUploading || isPreparing}
                onClick={() => pickerInputRefs.current.before?.click()}
              >
                <ImagePlus aria-hidden="true" />
                {t("Choose photos")}
              </Button>
            </div>
          </>
        )}

        <ul className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
          {Array.from({ length: REQUIRED_PHOTOS_PER_TYPE }, (_, index) => {
            const savedPhoto = persistedPhotos[index];
            const pendingPhoto = savedPhoto
              ? undefined
              : selected[index - persistedPhotos.length];

            return (
              <BeforePhotoSlot
                key={`before-photo-slot-${index + 1}`}
                number={index + 1}
                photo={savedPhoto}
                pendingPhoto={pendingPhoto}
                pendingStatus={
                  pendingPhoto
                    ? pendingUploadStatuses[pendingPhoto.id] ?? "idle"
                    : "idle"
                }
                progress={
                  pendingPhoto && activeUpload?.photoId === pendingPhoto.id
                    ? activeUpload.progress
                    : undefined
                }
                disabled={isUploading}
                onRemove={
                  pendingPhoto
                    ? () => removeSelectedPhoto(type, pendingPhoto.id)
                    : undefined
                }
                onReplace={
                  pendingPhoto
                    ? () => startReplacingPhoto(type, pendingPhoto.id)
                    : undefined
                }
                t={t}
              />
            );
          })}
        </ul>

        {selected.length > 0 && (
          <p className="text-sm text-muted-foreground" role="status">
            {t("Selected photos are previews only. Upload them to save.")}
          </p>
        )}

        {preparingPhotoType === type && (
          <p className="text-sm font-medium" role="status" aria-live="polite">
            <LoaderCircle className="mr-2 inline size-4 animate-spin" />
            {t("Preparing {type} photos...", { type: pickerLabel })}
          </p>
        )}

        {selected.length > 0 && (
          <Button
            type="button"
            className="min-h-12 w-full whitespace-normal sm:w-auto"
            disabled={isUploading || isPreparing}
            aria-busy={currentUpload}
            onClick={() => void uploadSelectedPhotos(type)}
          >
            {currentUpload ? (
              <LoaderCircle className="animate-spin" aria-hidden="true" />
            ) : (
              <Upload aria-hidden="true" />
            )}
            {currentUpload
              ? t("Uploading {type} photos...", { type: pickerLabel })
              : t("Upload Before Photos")}
          </Button>
        )}

        {uploadErrors.before && (
          <p
            role="alert"
            className="break-words text-sm text-destructive [overflow-wrap:anywhere]"
          >
            {uploadErrors.before}
          </p>
        )}
        {persistedCount === REQUIRED_PHOTOS_PER_TYPE && (
          <p
            className="flex items-center gap-2 rounded-xl bg-emerald-600/10 p-3 text-sm font-medium text-emerald-800 dark:text-emerald-300"
            role="status"
            aria-live="polite"
          >
            <CircleCheck className="size-5 shrink-0" aria-hidden="true" />
            {t("All three Before photos are uploaded and saved.")}
          </p>
        )}
      </section>
    );
  };

  const renderAfterPhotoStep = () => {
    const type = "after";
    const selected = selectedPhotos.after;
    const persistedPhotos = (job.afterPhotos ?? []).filter(
      (photo): photo is JobPhoto =>
        Boolean(
          photo &&
            photo.photoType === "after" &&
            typeof photo.url === "string" &&
            photo.url.length > 0,
        ),
    );
    const persistedCount = persistedCounts.after;
    const canSelectMore =
      persistedCount + selected.length < MAX_PHOTOS_PER_TYPE;
    const currentUpload = activeUpload?.photoType === type;
    const pickerLabel = t("After");

    return (
      <section
        id="employee-after-photos"
        aria-labelledby="employee-after-photos-title"
        className="scroll-mt-24 space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/40 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2
              id="employee-after-photos-title"
              className="text-lg font-semibold"
            >
              {t("After Maintenance Photos")}
            </h2>
            <p className="break-words text-sm leading-6 text-muted-foreground [overflow-wrap:anywhere]">
              {isBranchJob
                ? t("Capture three clear photos of the completed Branch work.")
                : t("Capture three clear photos after completing the ATM work.")}
            </p>
          </div>
        </div>

        <div className="flex min-w-0 items-center justify-between gap-3 rounded-2xl bg-[#0b2146] px-4 py-3 text-white">
          <div className="flex min-w-0 items-center gap-2.5">
            <Camera className="size-5 shrink-0 text-blue-300" aria-hidden="true" />
            <span className="min-w-0 break-words text-sm font-semibold tabular-nums [overflow-wrap:anywhere]">
              {t("{count} of {required} photos uploaded", {
                count: Math.min(REQUIRED_PHOTOS_PER_TYPE, persistedCount),
                required: REQUIRED_PHOTOS_PER_TYPE,
              })}
            </span>
          </div>
        </div>

        <div
          className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
          role="progressbar"
          aria-label={t("After photo progress")}
          aria-valuemin={0}
          aria-valuemax={REQUIRED_PHOTOS_PER_TYPE}
          aria-valuenow={Math.min(REQUIRED_PHOTOS_PER_TYPE, persistedCount)}
        >
          <div
            className="h-full rounded-full bg-[#1261d8] transition-[width]"
            style={{
              width: `${Math.min(100, (persistedCount / REQUIRED_PHOTOS_PER_TYPE) * 100)}%`,
            }}
          />
        </div>

        <p className="rounded-xl bg-primary/5 p-3 text-sm leading-6 text-foreground">
          {isBranchJob
            ? t("Make sure the relevant Branch equipment and completed work area are visible in each photo.")
            : t("Make sure the completed ATM work and full ATM are visible in each photo.")}
        </p>

        {persistedCount < REQUIRED_PHOTOS_PER_TYPE && (
          <>
            <input
              ref={(node) => {
                cameraInputRefs.current.after = node;
              }}
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              className="sr-only"
              aria-label={t("Take {type} photo", { type: pickerLabel })}
              disabled={!canSelectMore || isUploading || isPreparing}
              onChange={(event) => handleFileSelection(type, event)}
            />
            <input
              ref={(node) => {
                pickerInputRefs.current.after = node;
              }}
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              aria-label={t("Choose {type} photos", { type: pickerLabel })}
              disabled={!canSelectMore || isUploading || isPreparing}
              onChange={(event) => handleFileSelection(type, event)}
            />
            <input
              ref={(node) => {
                replaceInputRefs.current.after = node;
              }}
              type="file"
              accept="image/*"
              className="sr-only"
              aria-label={t("Replace a selected {type} photo", {
                type: pickerLabel,
              })}
              disabled={isUploading || isPreparing}
              onChange={(event) => handleFileSelection(type, event, true)}
            />
            <div className="flex flex-col gap-2 min-[480px]:flex-row">
              <Button
                type="button"
                variant="outline"
                className={employeeLanguageClasses(
                  language,
                  "min-h-11 w-full min-[480px]:w-auto",
                  "min-h-11 h-auto w-full whitespace-normal py-3 leading-5 min-[480px]:w-auto",
                )}
                disabled={!canSelectMore || isUploading || isPreparing}
                onClick={() => cameraInputRefs.current.after?.click()}
              >
                <Camera aria-hidden="true" />
                {t("Take photo")}
              </Button>
              <Button
                type="button"
                variant="outline"
                className={employeeLanguageClasses(
                  language,
                  "min-h-11 w-full min-[480px]:w-auto",
                  "min-h-11 h-auto w-full whitespace-normal py-3 leading-5 min-[480px]:w-auto",
                )}
                disabled={!canSelectMore || isUploading || isPreparing}
                onClick={() => pickerInputRefs.current.after?.click()}
              >
                <ImagePlus aria-hidden="true" />
                {t("Choose photos")}
              </Button>
            </div>
          </>
        )}

        <ul className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
          {Array.from({ length: REQUIRED_PHOTOS_PER_TYPE }, (_, index) => {
            const savedPhoto = persistedPhotos[index];
            const pendingPhoto = savedPhoto
              ? undefined
              : selected[index - persistedPhotos.length];

            return (
              <AfterPhotoSlot
                key={`after-photo-slot-${index + 1}`}
                number={index + 1}
                photo={savedPhoto}
                pendingPhoto={pendingPhoto}
                pendingStatus={
                  pendingPhoto
                    ? pendingUploadStatuses[pendingPhoto.id] ?? "idle"
                    : "idle"
                }
                progress={
                  pendingPhoto && activeUpload?.photoId === pendingPhoto.id
                    ? activeUpload.progress
                    : undefined
                }
                disabled={isUploading}
                onRemove={
                  pendingPhoto
                    ? () => removeSelectedPhoto(type, pendingPhoto.id)
                    : undefined
                }
                onReplace={
                  pendingPhoto
                    ? () => startReplacingPhoto(type, pendingPhoto.id)
                    : undefined
                }
                t={t}
              />
            );
          })}
        </ul>

        {selected.length > 0 && (
          <p className="text-sm text-muted-foreground" role="status">
            {t("Selected photos are previews only. Upload them to save.")}
          </p>
        )}

        {preparingPhotoType === type && (
          <p className="text-sm font-medium" role="status" aria-live="polite">
            <LoaderCircle className="mr-2 inline size-4 animate-spin" />
            {t("Preparing {type} photos...", { type: pickerLabel })}
          </p>
        )}

        {selected.length > 0 && (
          <Button
            type="button"
            className="min-h-12 w-full whitespace-normal sm:w-auto"
            disabled={isUploading || isPreparing}
            aria-busy={currentUpload}
            onClick={() => void uploadSelectedPhotos(type)}
          >
            {currentUpload ? (
              <LoaderCircle className="animate-spin" aria-hidden="true" />
            ) : (
              <Upload aria-hidden="true" />
            )}
            {currentUpload
              ? t("Uploading {type} photos...", { type: pickerLabel })
              : t("Upload After Photos")}
          </Button>
        )}

        {uploadErrors.after && (
          <p
            role="alert"
            className="break-words text-sm text-destructive [overflow-wrap:anywhere]"
          >
            {uploadErrors.after}
          </p>
        )}
        {persistedCount === REQUIRED_PHOTOS_PER_TYPE && (
          <p
            className="flex items-center gap-2 rounded-xl bg-emerald-600/10 p-3 text-sm font-medium text-emerald-800 dark:text-emerald-300"
            role="status"
            aria-live="polite"
          >
            <CircleCheck className="size-5 shrink-0" aria-hidden="true" />
            {t("All three After photos are uploaded and saved.")}
          </p>
        )}
      </section>
    );
  };

  return (
    <Card
      className={
        enableWizard
          ? "min-w-0 border-0 bg-transparent p-0 shadow-none"
          : "min-w-0 rounded-2xl border bg-card p-3 shadow-sm sm:p-4"
      }
    >
      {!enableWizard && (
        <CardHeader
          className={`min-w-0 ${employeeLanguageClasses(language, "p-0 pb-2", "p-0 pb-2")}`}
        >
          <CardTitle className="text-lg">{t("Field Work")}</CardTitle>
        </CardHeader>
      )}
      <CardContent
        className={`min-w-0 ${employeeLanguageClasses(language, "space-y-4 p-0", "space-y-3 p-0")}`}
      >
        {pendingIntentRecords.length > 0 && (
          <div
            className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-100"
            role="status"
          >
            <p className="font-medium">
              {t("Some uploaded photos are awaiting finalization.")}
            </p>
            <ul className="mt-1 list-disc pl-5">
              {pendingIntentRecords.map((record) => (
                <li key={record.clientPhotoId}>
                  <span>
                    {t(record.photoType === "before" ? "Before" : "After")} ·{" "}
                    {record.state === "uploaded"
                      ? t("Uploaded; finalization is pending.")
                      : record.state === "quarantined"
                        ? t("Verification requires administrator attention.")
                        : record.state === "failed"
                          ? t("Upload failed and can be retried.")
                          : t("Upload is being processed.")}
                  </span>
                  {record.state === "uploaded" && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="ml-2"
                      disabled={finalizingIntentId !== null}
                      onClick={() => retryPendingFinalization(record)}
                    >
                      {finalizingIntentId === record.uploadIntentId
                        ? t("Retrying...")
                        : t("Retry")}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        <EmployeeJobWorkflowWizard
          enabled={enableWizard}
          jobId={job._id}
          jobTitle={job.title}
          jobSubtitle={[job.jobId, targetDetails.name || targetDetails.identity]
            .filter(Boolean)
            .join(" · ")}
          steps={workflowSteps}
          canContinue={(stepId) => {
            if (stepId === "gps") {
              return gpsVerifiedForWorkflow && gpsReady;
            }
            if (stepId === "before") {
              return persistedCounts.before >= REQUIRED_PHOTOS_PER_TYPE;
            }
            return true;
          }}
          continueBlockedMessages={{
            gps: "Verify your location before proceeding.",
            before: "Save all three Before photos to continue to Perform Work.",
          }}
          navigationLocked={navigationLocked}
          navigationLockedMessage="Wait for the photo upload to finish before changing steps or putting the job on hold."
          onHold={onRequestHold}
          holdDisabled={holdDisabled || navigationLocked}
          holdDisabledMessage={
            navigationLocked
              ? "Wait for the photo upload to finish before changing steps or putting the job on hold."
              : holdDisabled
                ? "Save all three Before photos before putting this job on hold."
                : undefined
          }
          holdPending={holdPending}
          onComplete={() => setIsCompleteDialogOpen(true)}
          completeDisabled={completionActionDisabled}
          completePending={
            isVerifyingCompletionGps || completeMutation.isPending
          }
          completeDisabledMessage={completionDisabledMessage}
        >
        <section
          id="employee-gps-verification"
          aria-labelledby="employee-gps-verification-title"
          className="scroll-mt-24 space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/40 sm:p-6"
        >
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <MapPin className="size-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <h3
                id="employee-gps-verification-title"
                className="text-lg font-semibold"
              >
                {t("GPS Verification")}
              </h3>
              <p className="break-words text-sm leading-6 text-muted-foreground [overflow-wrap:anywhere]">
                {t(
                  isBranchJob
                    ? "Stay within 20 m of the assigned Branch. The server checks your location again when you complete the job."
                    : "Stay within 20 m of the assigned ATM. The server checks your location again when you complete the job.",
                )}
              </p>
            </div>
            <span
              className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
                gps && gpsFreshness === "fresh" && withinRadius
                  ? "bg-emerald-600/10 text-emerald-800 dark:text-emerald-300"
                  : gps && gpsFreshness === "fresh" && distance !== null
                    ? "bg-destructive/10 text-destructive"
                    : gpsFreshness === "stale"
                      ? "bg-amber-500/10 text-amber-900 dark:text-amber-200"
                    : "bg-muted text-muted-foreground"
              }`}
              role="status"
            >
              {branchRequestPending
                ? t("Waiting for Admin Approval")
                : gps && gpsFreshness === "fresh" && withinRadius
                ? t("Within 20 m")
                : gps && gpsFreshness === "fresh" && distance !== null
                  ? t("Outside 20 m")
                  : gpsFreshness === "stale"
                    ? t("Stale location")
                    : isLocating
                      ? t("Checking location...")
                      : t("Not checked")}
            </span>
          </div>

          {enableWizard &&
            (targetAtm || targetDetails.name || targetDetails.identity) && (
              <div className="rounded-xl bg-foreground px-4 py-3 text-background">
                <p className="text-xs font-medium opacity-75">
                  {t(isBranchJob ? "Assigned Branch" : "Assigned ATM")}
                </p>
                <p className="mt-1 break-words text-base font-semibold [overflow-wrap:anywhere]">
                  {targetAtm
                    ? targetAtm.clientAtmId ||
                      targetAtm.atmId ||
                      targetAtm.locationName ||
                      t("Not available")
                    : targetDetails.name ||
                      targetDetails.identity ||
                      t("Not available")}
                </p>
                {targetLocationDetails.filter(Boolean).length > 0 && (
                  <p className="mt-1 break-words text-sm opacity-80 [overflow-wrap:anywhere]">
                    {targetLocationDetails.filter(Boolean).join(" · ")}
                  </p>
                )}
              </div>
            )}

          {!gpsTarget &&
          isBranchJob &&
          gpsTargetResolution.locationUnconfigured === true ? (
            <div
              className="space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4"
              role="status"
            >
              <h4 className="font-semibold">
                {t("Branch Location Not Configured")}
              </h4>
              <p className="text-sm leading-6">
                {t(
                  "The official location for this Branch has not been configured. If you are currently at the Branch, submit your current location for Admin approval.",
                )}
              </p>
              {branchRequestPending ? (
                <div className="space-y-3">
                  <p className="font-medium">{t("Waiting for Admin Approval")}</p>
                  <p className="text-sm leading-6">
                    {t(
                      "Your location request has been submitted successfully. Please wait for Admin approval.",
                    )}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    disabled={branchJobRequestsQuery.isFetching}
                    onClick={() => {
                      void Promise.all([
                        branchJobRequestsQuery.refetch(),
                        queryClient.invalidateQueries({
                          queryKey: ["job", job._id],
                        }),
                        queryClient.invalidateQueries({
                          queryKey: ["branches", branchId],
                        }),
                      ]);
                    }}
                  >
                    {branchJobRequestsQuery.isFetching
                      ? t("Refreshing...")
                      : t("Refresh Status")}
                  </Button>
                </div>
              ) : (
                <>
                  {branchRequestRejected && (
                    <div className="space-y-1 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                      <p className="font-semibold">
                        {t("Location request rejected")}
                      </p>
                      {latestBranchJobRequest?.rejectionReason && (
                        <p className="break-words">
                          {latestBranchJobRequest.rejectionReason}
                        </p>
                      )}
                      <p>
                        {t(
                          "Capture your current GPS location again and resubmit for Admin approval.",
                        )}
                      </p>
                    </div>
                  )}
                  {branchJobRequestsQuery.isError && (
                    <p className="text-sm text-destructive" role="alert">
                      {t("Could not refresh Branch location request status.")}
                    </p>
                  )}
                  {!gps && (
                    <p className="text-sm">
                      {t(
                        "Allow location access when your browser asks, then capture your current location.",
                      )}
                    </p>
                  )}
                </>
              )}
            </div>
          ) : !gpsTarget && isBranchJob ? (
            <p
              className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-sm leading-6"
              role="status"
            >
              {t(
                gpsTargetResolution.error ??
                  "Branch location could not be verified. Verify the linked Branch in Branch Master.",
              )}
            </p>
          ) : !gpsTarget && !isBranchJob ? (
            <p
              className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-sm leading-6"
              role="status"
            >
              {t(
                "ATM location is not configured. Acquire your current location and submit it for Admin or SuperAdmin approval before completing this job.",
              )}
            </p>
          ) : null}

          {gps && (
            <dl className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-muted/50 p-3">
                <dt className="text-sm text-muted-foreground">
                  {t(isBranchJob ? "Distance from Branch" : "Distance from ATM")}
                </dt>
                <dd
                  className={`mt-1 text-lg font-semibold tabular-nums ${
                    gpsFreshness === "fresh" && distance !== null && withinRadius
                      ? "text-emerald-700 dark:text-emerald-300"
                      : gpsFreshness === "fresh" && distance !== null
                        ? "text-destructive"
                        : ""
                  }`}
                >
                  {distance !== null
                    ? t("{distance} m", { distance })
                    : t("Not available")}
                </dd>
              </div>
              <div className="rounded-xl bg-muted/50 p-3">
                <dt className="text-sm text-muted-foreground">
                  {t("GPS accuracy")}
                </dt>
                <dd className="mt-1 text-lg font-semibold tabular-nums">
                  {t("±{accuracy} m", { accuracy: Math.round(gps.accuracy) })}
                </dd>
              </div>
              <div className="rounded-xl bg-muted/50 p-3">
                <dt className="text-sm text-muted-foreground">
                  {t("Captured at")}
                </dt>
                <dd className="mt-1 break-words text-sm font-semibold leading-5 [overflow-wrap:anywhere]">
                  {new Date(gps.capturedAtMs).toLocaleString(
                    language === "ta" ? "ta-IN" : "en-IN",
                  )}
                </dd>
              </div>
            </dl>
          )}

          {gps && gpsFreshness === "fresh" && withinRadius && (
            <p
              className="flex items-start gap-2 rounded-xl bg-emerald-600/10 p-3 text-sm leading-6 text-emerald-800 dark:text-emerald-300"
              role="status"
              aria-live="polite"
            >
              <CircleCheck className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
              <span>
                {t("Location captured within 20 m. The server will validate again at completion.")}
              </span>
            </p>
          )}
          {gps &&
            gpsFreshness === "fresh" &&
            distance !== null &&
            !withinRadius && (
            <p
              className="rounded-xl bg-destructive/10 p-3 text-sm leading-6 text-destructive"
              role="alert"
            >
              {t(
                isBranchJob
                  ? "Move within 20 m of the Branch and refresh your location to continue."
                  : "Move within 20 m of the ATM and refresh your location to continue.",
              )}
            </p>
          )}
          {gps && gpsFreshness === "stale" && (
            <p
              className="rounded-xl bg-amber-500/10 p-3 text-sm leading-6 text-amber-900 dark:text-amber-200"
              role="alert"
              aria-live="assertive"
            >
              {t(
                "GPS location is older than 2 minutes. Capture GPS again before completing the job.",
              )}
            </p>
          )}
          {gps && gpsFreshness === "invalid" && (
            <p
              className="rounded-xl bg-destructive/10 p-3 text-sm leading-6 text-destructive"
              role="alert"
            >
              {t(
                "GPS capture timestamp is invalid. Capture GPS again before completing the job.",
              )}
            </p>
          )}
          {gps && gps.accuracy > 20 && (
            <p className="text-sm leading-6 text-muted-foreground">
              {t(
                "GPS accuracy is low. Retry from a location with a clearer signal if possible.",
              )}
            </p>
          )}
          {gpsError && (
            <p
              role="alert"
              className="rounded-xl bg-destructive/10 p-3 text-sm leading-6 text-destructive [overflow-wrap:anywhere]"
            >
              {gpsError}
            </p>
          )}

          {!gps && !gpsError && (
            <p className="rounded-xl bg-primary/5 p-3 text-sm leading-6">
              {t("Allow location access when your browser asks, then verify your current location.")}
            </p>
          )}

          {isBranchJob &&
            gpsTargetResolution.locationUnconfigured === true &&
            !branchRequestPending &&
            gps &&
            gpsFreshness === "fresh" && (
              <div className="space-y-3 rounded-xl border-t pt-4">
                {!isAcceptableATMLocationRequestAccuracy(gps.accuracy) && (
                  <p className="text-sm text-destructive" role="alert">
                    {t(
                      "GPS accuracy must be 50 meters or better. Retry GPS capture in a clearer area before submitting the location request.",
                    )}
                  </p>
                )}
                <label className="flex min-h-11 items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={branchSubmissionConfirmed}
                    onChange={(event) =>
                      setBranchSubmissionConfirmed(event.target.checked)
                    }
                    disabled={
                      !isGpsCaptureFresh(gps.capturedAtMs) ||
                      !isAcceptableATMLocationRequestAccuracy(gps.accuracy)
                    }
                  />
                  <span>{t("I confirm I am currently at this Branch.")}</span>
                </label>
                <Button
                  type="button"
                  className="min-h-11 w-full whitespace-normal sm:w-auto"
                  onClick={() => void submitBranchJobLocationForReview()}
                  disabled={
                    locationRequestMutation.isPending ||
                    branchJobRequestsQuery.isLoading ||
                    branchJobRequestsQuery.isError ||
                    !branchSubmissionConfirmed ||
                    !isGpsCaptureFresh(gps.capturedAtMs) ||
                    !isAcceptableATMLocationRequestAccuracy(gps.accuracy)
                  }
                >
                  {locationRequestMutation.isPending ? (
                    <LoaderCircle className="animate-spin" />
                  ) : (
                    <MapPin />
                  )}
                  {locationRequestMutation.isPending
                    ? t("Submitting location request...")
                    : t("Submit Current Location")}
                </Button>
              </div>
            )}
          {branchTaskConflict && (
            <Link
              to="/employee/location-tasks"
              className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4"
            >
              {t("Open Location Tasks")}
            </Link>
          )}

          <div className="flex flex-col gap-2 min-[480px]:flex-row">
            <Button
              type="button"
              className={employeeLanguageClasses(
                language,
                "min-h-12 w-full min-[480px]:w-auto",
                "min-h-12 h-auto w-full whitespace-normal py-3 leading-5 min-[480px]:w-auto",
              )}
              onClick={acquireLocation}
              disabled={
                isLocating ||
                locationRequestMutation.isPending ||
                branchRequestPending
              }
              aria-busy={isLocating}
            >
              {isLocating ? (
                <LoaderCircle className="animate-spin" />
              ) : (
                <MapPin />
              )}
              {isLocating
                ? t("Checking location...")
                : gpsTargetResolution.locationUnconfigured
                  ? gps
                    ? t("Capture Current Location Again")
                    : t("Capture Current Location")
                : gps
                  ? t("Retry GPS capture")
                  : t("Verify Location")}
            </Button>
            {!enableWizard &&
              gps &&
              gpsFreshness === "fresh" &&
              isGpsCaptureFresh(gps.capturedAtMs) &&
              withinRadius &&
              !isBranchJob && (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-12 w-full whitespace-normal min-[480px]:w-auto"
                  onClick={() =>
                    document
                      .getElementById("employee-before-photos")
                      ?.scrollIntoView({
                        behavior: window.matchMedia(
                          "(prefers-reduced-motion: reduce)",
                        ).matches
                          ? "auto"
                          : "smooth",
                        block: "start",
                      })
                  }
                >
                  {t("Continue to Before photos")}
                </Button>
              )}
          </div>

          {targetAtm &&
            canSubmitEmployeeATMLocationRequest(targetAtm) &&
            gps && (
            <div className="space-y-2 border-t pt-4">
              {!isAcceptableATMLocationRequestAccuracy(gps.accuracy) && (
                <p className="text-sm text-destructive" role="alert">
                  {t(
                    "GPS accuracy must be 50 meters or better. Retry GPS capture in a clearer area before submitting the location request.",
                  )}
                </p>
              )}
              <Button
                type="button"
                variant="outline"
                className="min-h-11 w-full whitespace-normal sm:w-auto"
                onClick={submitCurrentLocationForReview}
                disabled={
                  locationRequestMutation.isPending ||
                  !isAcceptableATMLocationRequestAccuracy(gps.accuracy)
                }
              >
                {locationRequestMutation.isPending ? (
                  <LoaderCircle className="animate-spin" />
                ) : (
                  <MapPin />
                )}
                {locationRequestMutation.isPending
                  ? t("Submitting location request...")
                  : t("Submit Current Location for ATM Review")}
              </Button>
            </div>
          )}
        </section>

        {renderBeforePhotoStep()}

        <div className="space-y-4">
        <section
          id="employee-work-description"
          aria-labelledby="employee-work-description-title"
          className="scroll-mt-24 space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/40 sm:p-6"
        >
          <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                <ClipboardCheck className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 space-y-1">
                <h3
                  id="employee-work-description-title"
                  className="text-lg font-semibold"
                >
                  {t("Work instructions")}
                </h3>
                <p className="text-sm leading-6 text-muted-foreground">
                  {t("Complete the requested work and record anything used.")}
                </p>
              </div>
            </div>
            <span className="rounded-full bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary">
              {t("Work in progress")}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl border bg-background p-3">
              <p className="text-xs text-muted-foreground">{t("GPS evidence")}</p>
              <p className={`mt-1 text-sm font-semibold ${gps && gpsFreshness === "fresh" && withinRadius ? "text-emerald-700 dark:text-emerald-300" : ""}`}>
                {gps && gpsFreshness === "fresh" && withinRadius
                  ? t("Verified")
                  : t("Not verified")}
              </p>
            </div>
            <div className="rounded-xl border bg-background p-3">
              <p className="text-xs text-muted-foreground">{t("Before photos")}</p>
              <p className="mt-1 text-sm font-semibold tabular-nums">
                {persistedCounts.before}/{REQUIRED_PHOTOS_PER_TYPE}
              </p>
            </div>
          </div>

          {workDescription}
          {!enableWizard && (materials || additionalWorkers) && (
            <div className="grid min-w-0 gap-4 lg:grid-cols-2">
              {materials && (
                <section
                  aria-labelledby="employee-materials-title"
                  className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-background p-3 dark:border-slate-800 sm:p-4"
                >
                  <div className="mb-3 flex items-center gap-2">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                      <Package className="size-4" aria-hidden="true" />
                    </span>
                    <h3
                      id="employee-materials-title"
                      className="text-base font-semibold"
                    >
                      {t("Materials Used")}
                    </h3>
                  </div>
                  {materials}
                </section>
              )}
              {additionalWorkers && (
                <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-background dark:border-slate-800">
                  {additionalWorkers}
                </div>
              )}
            </div>
          )}
        </section>

        {enableWizard && (
          <section
            aria-labelledby="employee-materials-workers-title"
            className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/40 sm:p-6"
          >
            <div className="space-y-1">
              <h3
                id="employee-materials-workers-title"
                className="text-lg font-semibold"
              >
                {t("Materials & Additional Workers")}
              </h3>
              <p className="text-sm leading-6 text-muted-foreground">
                {t("Materials and additional workers are optional.")}
              </p>
            </div>
            <div className="grid min-w-0 gap-4 lg:grid-cols-2">
              {materials && (
                <section
                  aria-labelledby="employee-materials-title"
                  className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-background p-3 dark:border-slate-800 sm:p-4"
                >
                  <div className="mb-3 flex items-center gap-2">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                      <Package className="size-4" aria-hidden="true" />
                    </span>
                    <h4
                      id="employee-materials-title"
                      className="text-base font-semibold"
                    >
                      {t("Materials Used")}
                    </h4>
                  </div>
                  {materials}
                </section>
              )}
              {additionalWorkers && (
                <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-background dark:border-slate-800">
                  {additionalWorkers}
                </div>
              )}
            </div>
          </section>
        )}
        </div>

        {renderAfterPhotoStep()}

        <section
          aria-labelledby="employee-job-completion-review-title"
          className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/40 sm:p-6"
        >
          <header className="flex min-w-0 items-center gap-3">
            <span className="flex min-w-0 items-center gap-2">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                <ClipboardCheck className="size-4" aria-hidden="true" />
              </span>
              <h3
                id="employee-job-completion-review-title"
                className="min-w-0 break-words text-lg font-semibold [overflow-wrap:anywhere]"
              >
                {t("Job Completion Review")}
              </h3>
            </span>
          </header>
          <div className="space-y-4">
            {completionGpsError && (
              <p
                className="break-words rounded-xl border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-100 [overflow-wrap:anywhere]"
                role="alert"
              >
                {completionGpsError}
              </p>
            )}
            {enableWizard && (
              <p className="text-sm leading-6 text-muted-foreground">
                {t("A fresh location is verified when you confirm completion.")}
              </p>
            )}
            {enableWizard && (
              <section className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950/40">
              <h4 className="text-sm font-semibold">{t("Job information")}</h4>
              <p className="mt-1 break-words text-sm font-medium [overflow-wrap:anywhere]">
                {job.title}
              </p>
              {job.description && (
                <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground [overflow-wrap:anywhere]">
                  {job.description}
                </p>
              )}
              {complaint && (
                <div className="mt-3 space-y-1">
                  <p className="text-sm font-medium">{t("Complaint")}</p>
                  {complaint.title && (
                    <p className="text-sm">{complaint.title}</p>
                  )}
                  {complaint.description && (
                    <p className="whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground [overflow-wrap:anywhere]">
                      {complaint.description}
                    </p>
                  )}
                </div>
              )}
              </section>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div
                className={`rounded-xl border p-3 ${
                  gps && gpsFreshness === "fresh" && withinRadius
                    ? "border-emerald-500/30 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200"
                    : "border-amber-500/30 bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
                }`}
              >
                <p className="text-xs font-medium">{t("GPS evidence")}</p>
                <p className="mt-1 text-sm font-semibold">
                  {gps && gpsFreshness === "fresh" && withinRadius
                    ? t("Verified")
                    : t("Not verified")}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950/40">
                <p className="text-xs font-medium text-muted-foreground">{t("Materials Used")}</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">{recordedMaterials.length}</p>
                {recordedMaterials.length > 0 && (
                  <p className="mt-1 line-clamp-2 break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    {recordedMaterials
                      .slice(0, 3)
                      .map((entry) => `${entry.itemNameSnapshot} · ${entry.quantity} ${entry.unitSnapshot}`)
                      .join(", ")}
                  </p>
                )}
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950/40">
                <p className="text-xs font-medium text-muted-foreground">{t("Additional Workers")}</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">{recordedAdditionalWorkers.length}</p>
                {recordedAdditionalWorkers.length > 0 && (
                  <p className="mt-1 line-clamp-2 break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    {recordedAdditionalWorkers
                      .slice(0, 3)
                      .map((worker) => `${worker.workerType} · ${worker.quantity}`)
                      .join(", ")}
                  </p>
                )}
              </div>
              {photoTypes.map(({ type, title }) => (
                <div
                  key={`review-count-${type}`}
                  className={`rounded-xl border p-3 ${
                    persistedCounts[type] >= REQUIRED_PHOTOS_PER_TYPE
                      ? "border-emerald-500/30 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200"
                      : "border-amber-500/30 bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
                  }`}
                >
                  <p className="text-xs font-medium">{t(title)}</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums">
                    {Math.min(REQUIRED_PHOTOS_PER_TYPE, persistedCounts[type])}/
                    {REQUIRED_PHOTOS_PER_TYPE}
                  </p>
                </div>
              ))}
            </div>
            {!evidenceComplete && (
              <section
                aria-label={t("Missing photo evidence")}
                className="space-y-2"
              >
                <h3 className="text-sm font-semibold">
                  {t("Missing photo evidence")}
                </h3>
                <ul className="space-y-1 text-sm text-muted-foreground">
                  {photoTypes
                    .filter(
                      ({ type }) =>
                        persistedCounts[type] < REQUIRED_PHOTOS_PER_TYPE,
                    )
                    .map(({ type }) => (
                      <li key={type}>
                        {t(
                          "{type}: {count}/{required} saved; {remaining} remaining",
                          {
                            type: t(type === "before" ? "Before" : "After"),
                            count: Math.min(
                              REQUIRED_PHOTOS_PER_TYPE,
                              persistedCounts[type],
                            ),
                            required: REQUIRED_PHOTOS_PER_TYPE,
                            remaining: Math.max(
                              0,
                              REQUIRED_PHOTOS_PER_TYPE - persistedCounts[type],
                            ),
                          },
                        )}
                      </li>
                    ))}
                </ul>
              </section>
            )}

            {enableWizard &&
              (!evidenceComplete ||
              isUploading ||
              pendingIntentRecords.length > 0 ||
                cleaningDetailsMissing) && (
              <section
                aria-label={t("Missing requirements")}
                className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-50 p-3 text-amber-950 dark:bg-amber-950/30 dark:text-amber-100"
              >
                <h3 className="text-sm font-semibold">
                  {t("Missing requirements")}
                </h3>
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {photoTypes
                    .filter(
                      ({ type }) =>
                        persistedCounts[type] < REQUIRED_PHOTOS_PER_TYPE,
                    )
                    .map(({ type }) => (
                      <li key={`missing-${type}`}>
                        {t(
                          "{type}: {count}/{required} saved; {remaining} remaining",
                          {
                            type: t(type === "before" ? "Before" : "After"),
                            count: Math.min(
                              REQUIRED_PHOTOS_PER_TYPE,
                              persistedCounts[type],
                            ),
                            required: REQUIRED_PHOTOS_PER_TYPE,
                            remaining: Math.max(
                              0,
                              REQUIRED_PHOTOS_PER_TYPE - persistedCounts[type],
                            ),
                          },
                        )}
                      </li>
                    ))}
                  {isUploading && <li>{t("Photo upload is in progress.")}</li>}
                  {pendingIntentRecords.length > 0 && (
                    <li>{t("Some uploaded photos are awaiting finalization.")}</li>
                  )}
                  {cleaningDetailsMissing && (
                    <li>
                      {actualCleanerType === "OUTSOURCED"
                        ? t("Enter the outsourced cleaner's name.")
                        : t("Select a cleaner type to complete this cleaning job.")}
                    </li>
                  )}
                </ul>
              </section>
            )}

            <section
              aria-label={t("Completion readiness")}
              className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950/40"
            >
              <h3 className="text-sm font-semibold">{t("Completion readiness")}</h3>
              <ul className="mt-2 space-y-2 text-sm">
                <li className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">{t("GPS evidence")}</span>
                  <span className={gpsReady ? "font-semibold text-emerald-700 dark:text-emerald-300" : "font-semibold text-blue-700 dark:text-blue-300"}>
                    {gpsReady
                      ? t("Ready")
                      : t("Verified on completion")}
                  </span>
                </li>
                <li className="flex items-center justify-between gap-3">
                  <span className="text-muted-foreground">{t("Photo evidence")}</span>
                  <span className={evidenceComplete ? "font-semibold text-emerald-700 dark:text-emerald-300" : "font-semibold text-amber-700 dark:text-amber-300"}>
                    {evidenceComplete ? t("Ready") : t("Incomplete")}
                  </span>
                </li>
                {enableWizard && isCleaningJob && (
                  <li className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">{t("Cleaner type")}</span>
                    <span className={cleaningDetailsMissing ? "font-semibold text-amber-700 dark:text-amber-300" : "font-semibold text-emerald-700 dark:text-emerald-300"}>
                      {cleaningDetailsMissing ? t("Required") : t("Ready")}
                    </span>
                  </li>
                )}
                {isUploading && (
                  <li className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">{t("Photo upload")}</span>
                    <span className="font-semibold text-primary">{t("In progress")}</span>
                  </li>
                )}
              </ul>
            </section>

            <JobPhotoGallery
              beforePhotos={job.beforePhotos}
              afterPhotos={job.afterPhotos}
              compact
              showCounts={false}
            />

            {evidenceComplete && (
              <p
                className="flex items-center gap-2 border-l-2 border-emerald-600 py-2 pl-3 text-sm font-medium"
                role="status"
                aria-live="polite"
              >
                <CircleCheck
                  className="size-5 shrink-0 text-emerald-700 dark:text-emerald-300"
                  aria-hidden="true"
                />
                {t("All 3 Before and 3 After photos are uploaded.")}
              </p>
            )}
          </div>
        </section>
        </EmployeeJobWorkflowWizard>
      </CardContent>

      <Dialog
        open={isCompleteDialogOpen}
        onOpenChange={(open) => {
          if (!completeMutation.isPending && !isVerifyingCompletionGps) {
            setIsCompleteDialogOpen(open);
          }
        }}
      >
        <DialogContent className="max-h-[95dvh] w-[calc(100vw-1rem)] max-w-lg overflow-y-auto">
          <DialogTitle>{t("Complete this job?")}</DialogTitle>
          <DialogDescription className="mt-2">
            {t(
              "After you confirm, a fresh GPS position will be checked by the server. Once completed, you cannot continue working on this job unless an authorized user changes its status.",
            )}
          </DialogDescription>
          {isVerifyingCompletionGps && (
            <p
              className="mt-3 flex items-center gap-2 text-sm font-medium text-primary"
              role="status"
              aria-live="polite"
            >
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
              {t("Verifying location...")}
            </p>
          )}
          {isCleaningJob && (
            <div className="mt-5 space-y-4">
              <div className="space-y-2">
                <label
                  className="text-sm font-medium"
                  htmlFor="actual-cleaner-type"
                >
                  {t("Cleaner type")}
                </label>
                <Select
                  value={actualCleanerType}
                  onValueChange={(value) => {
                    if (value !== "INTERNAL" && value !== "OUTSOURCED") return;
                    setActualCleanerType(value);
                    setCleanerValidationError(null);
                    if (value === "INTERNAL") setOutsourcedCleanerName("");
                  }}
                >
                  <SelectTrigger
                    id="actual-cleaner-type"
                    aria-required="true"
                    aria-invalid={cleanerValidationError === "type"}
                    aria-describedby={
                      cleanerValidationError === "type"
                        ? "actual-cleaner-type-error"
                        : undefined
                    }
                  >
                    <SelectValue placeholder={t("Select a cleaner type")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="INTERNAL">
                      {t("Internal employee")}
                    </SelectItem>
                    <SelectItem value="OUTSOURCED">
                      {t("Outsourced cleaner")}
                    </SelectItem>
                  </SelectContent>
                </Select>
                {cleanerValidationError === "type" && (
                  <p
                    id="actual-cleaner-type-error"
                    className="text-sm text-destructive"
                    role="alert"
                  >
                    {t("Select a cleaner type to complete this cleaning job.")}
                  </p>
                )}
              </div>
              {actualCleanerType === "OUTSOURCED" && (
                <div className="space-y-2">
                  <label
                    className="text-sm font-medium"
                    htmlFor="outsourced-cleaner-name"
                  >
                    {t("Outsourced cleaner name")}
                  </label>
                  <input
                    id="outsourced-cleaner-name"
                    type="text"
                    maxLength={160}
                    required
                    value={outsourcedCleanerName}
                    aria-invalid={cleanerValidationError === "name"}
                    aria-describedby={
                      cleanerValidationError === "name"
                        ? "outsourced-cleaner-name-error"
                        : undefined
                    }
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onChange={(event) => {
                      setOutsourcedCleanerName(event.target.value);
                      if (event.target.value.trim()) {
                        setCleanerValidationError(null);
                      }
                    }}
                  />
                  {cleanerValidationError === "name" && (
                    <p
                      id="outsourced-cleaner-name-error"
                      className="text-sm text-destructive"
                      role="alert"
                    >
                      {t("Enter the outsourced cleaner's name.")}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={
                completeMutation.isPending || isVerifyingCompletionGps
              }
              onClick={() => setIsCompleteDialogOpen(false)}
            >
              {t("Cancel")}
            </Button>
            <Button
              type="button"
              className="min-h-11"
              disabled={completeMutation.isPending || isVerifyingCompletionGps}
              aria-busy={isVerifyingCompletionGps || completeMutation.isPending}
              onClick={completeJob}
            >
              {(isVerifyingCompletionGps || completeMutation.isPending) && (
                <LoaderCircle className="animate-spin" />
              )}
              {t(
                isVerifyingCompletionGps
                  ? "Verifying location..."
                  : completeMutation.isPending
                    ? "Completing..."
                    : "Confirm completion",
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
