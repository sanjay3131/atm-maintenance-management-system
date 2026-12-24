import { isAxiosError } from "axios";
import {
  ArrowLeft,
  Check,
  CircleAlert,
  Clock3,
  LoaderCircle,
  MapPin,
  Pause,
  Play,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import EmployeeFieldWorkPanel from "@/features/jobs/components/EmployeeFieldWorkPanel";
import EmployeeAdditionalWorkersSection from "@/features/jobs/components/EmployeeAdditionalWorkersSection";
import EmployeeMaterialUsageSection from "@/features/jobs/components/EmployeeMaterialUsageSection";
import JobPhotoGallery from "@/features/jobs/components/JobPhotoGallery";
import {
  useAcceptJob,
  useHoldJob,
  useStartJob,
} from "@/features/jobs/hooks/useJobLifecycle";
import { useJobHistory } from "@/features/jobs/hooks/useJobHistory";
import { useJobMaterialUsage } from "@/features/jobs/hooks/useJobMaterialUsage";
import { useJob } from "@/features/jobs/hooks/useJob";
import {
  employeeDisplayLabel,
  employeeErrorMessage,
  employeeJobStatusLabel,
  employeeLanguageClasses,
  useEmployeeLanguage,
} from "@/features/employee-portal/i18n";
import {
  formatAcSubType,
  formatJobWorkType,
} from "@/features/jobs/utils/jobWorkType.utils";
import {
  EMPLOYEE_REQUIRED_PHOTOS_PER_TYPE,
  getEmployeeFieldworkProgress,
  getEmployeeJobDetailsScreen,
  canLoadEmployeeMaterialUsage,
  getEmployeeWorkflowStages,
} from "@/features/jobs/utils/employeeJobDetails.utils";
import { getEmployeeJobStatusClassName } from "@/features/jobs/utils/employeeJobs.utils";
import { getEmployeeJobTargetDetails } from "@/features/jobs/utils/employeeJobTarget.utils";
import { formatHistoryDetailLines } from "@/features/jobs/utils/formatJobHistoryDetails";
import { isValidAdditionalWorkersVersion } from "@/features/jobs/utils/additionalWorkers.utils";
import type {
  Job,
  JobHistoryEntry,
  JobStatus,
  JobUser,
} from "@/features/jobs/types/job.types";

type EmployeeScreen =
  | "assigned"
  | "accepted"
  | "on-hold"
  | "in-progress"
  | "completed"
  | "other";

const EMPTY_HISTORY: JobHistoryEntry[] = [];

function formatDate(value: string | null | undefined, language: "ta" | "en") {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? null
    : date.toLocaleString(language === "ta" ? "ta-IN" : "en-IN");
}

function formatScheduledDate(value: string, language: "ta" | "en") {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? null
    : date.toLocaleDateString(language === "ta" ? "ta-IN" : "en-IN", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "short",
        day: "numeric",
      });
}

function getPersonName(person?: JobUser | string | null) {
  if (!person || typeof person === "string") return "";
  return [person.firstName, person.lastName].filter(Boolean).join(" ");
}

function DetailRow({
  label,
  value,
}: {
  label: string;
  value: string | null | undefined;
}) {
  const { t } = useEmployeeLanguage();
  return (
    <div className="flex min-w-0 flex-col gap-1 border-b border-border py-2 last:border-b-0 sm:flex-row sm:justify-between sm:gap-4">
      <dt className="break-words text-sm text-muted-foreground [overflow-wrap:anywhere]">
        {label}
      </dt>
      <dd className="min-w-0 break-words text-sm font-medium [overflow-wrap:anywhere] sm:text-right">
        {value || t("Not available")}
      </dd>
    </div>
  );
}

function getScreen(status: JobStatus): EmployeeScreen {
  if (status === "ON_HOLD") return "on-hold";
  return getEmployeeJobDetailsScreen(status);
}

function getATM(job: Job) {
  return typeof job.atmId === "object" && job.atmId ? job.atmId : null;
}

function getHoldHistoryEntry(history: JobHistoryEntry[]) {
  return [...history]
    .filter(
      (entry) =>
        entry.action === "status_changed" && entry.toStatus === "ON_HOLD",
    )
    .sort(
      (left, right) =>
        new Date(right.performedAt).getTime() -
        new Date(left.performedAt).getTime(),
    )[0];
}

function getHoldReason(history: JobHistoryEntry[]) {
  const holdEntry = getHoldHistoryEntry(history);
  if (!holdEntry?.details || typeof holdEntry.details !== "object") return "";
  const details = holdEntry.details as Record<string, unknown>;
  return typeof details.holdReason === "string"
    ? details.holdReason.trim()
    : "";
}

function getHistoryActionLabel(
  entry: JobHistoryEntry,
  t: ReturnType<typeof useEmployeeLanguage>["t"],
) {
  if (entry.action === "status_changed") {
    if (entry.toStatus === "IN_PROGRESS" && entry.fromStatus === "ON_HOLD") {
      return t("Resumed");
    }
    if (entry.toStatus === "IN_PROGRESS") return t("Started");
    if (entry.toStatus === "ON_HOLD") return t("Put On Hold");
    if (entry.toStatus === "ACCEPTED") return t("Accepted");
    if (entry.toStatus === "COMPLETED") return t("Completed");
  }

  const labels: Record<string, string> = {
    created: "Job Created",
    assigned: "Assigned",
    photo_uploaded: "Photo Uploaded",
    gps_validated: "GPS Validated",
    reassigned: "Reassigned",
    verified: "Verified",
    approved: "Approved",
    rejected: "Rejected",
    closed: "Closed",
    cancelled: "Cancelled",
    note_added: "Note Added",
    additional_worker_added: "Additional Worker Added",
    additional_worker_updated: "Additional Worker Updated",
    additional_worker_removed: "Additional Worker Removed",
  };
  const label = labels[entry.action] ?? entry.action;
  return employeeDisplayLabel(label, t);
}

function WorkflowProgress({ job }: { job: Job }) {
  const { t } = useEmployeeLanguage();
  const stages = getEmployeeWorkflowStages(job);
  const shortLabels = {
    gps: "GPS",
    before: "Before",
    work: "Maintenance",
    after: "After",
    review: "Complete",
  } as const;

  return (
    <nav
      aria-label={t("Job workflow progress")}
      className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950 sm:p-4"
    >
      <ol className="grid grid-cols-5 gap-1">
        {stages.map((stage, index) => (
          <li
            key={stage.id}
            className="relative min-w-0 text-center"
            aria-current={stage.state === "in-progress" ? "step" : undefined}
          >
            {index > 0 && (
              <span
                aria-hidden="true"
                className={`absolute left-[-50%] right-1/2 top-3.5 h-0.5 ${
                  stages[index - 1]?.state === "completed"
                    ? "bg-emerald-500"
                    : "bg-slate-200 dark:bg-slate-700"
                }`}
              />
            )}
            <span
              className={`relative z-10 mx-auto grid size-7 place-items-center rounded-full border-2 text-[10px] font-bold ${
                stage.state === "completed"
                  ? "border-emerald-600 bg-emerald-600 text-white"
                  : stage.state === "in-progress"
                    ? "border-[#1261d8] bg-[#1261d8] text-white ring-4 ring-blue-100 dark:ring-blue-950"
                    : stage.state === "needs-attention"
                      ? "border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200"
                      : "border-slate-200 bg-white text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
              }`}
              aria-label={`${t(stage.label)}: ${t(
                stage.state === "needs-attention"
                  ? "Needs attention"
                  : stage.state === "in-progress"
                    ? "In progress"
                    : stage.state === "completed"
                      ? "Completed"
                      : "Not started",
              )}`}
            >
              {stage.state === "completed" ? (
                <Check className="size-4" aria-hidden="true" />
              ) : stage.state === "needs-attention" ? (
                <CircleAlert className="size-3.5" aria-hidden="true" />
              ) : (
                index + 1
              )}
            </span>
            <span
              className={`mt-1 block truncate text-[10px] font-semibold leading-4 ${
                stage.state === "in-progress"
                  ? "text-blue-700 dark:text-blue-300"
                  : stage.state === "completed"
                    ? "text-emerald-700 dark:text-emerald-300"
                    : "text-slate-500 dark:text-slate-400"
              }`}
            >
              {t(shortLabels[stage.id])}
            </span>
            <span className="sr-only">
              {t(
                stage.state === "needs-attention"
                  ? "Needs attention"
                  : stage.state === "in-progress"
                    ? "In progress"
                    : stage.state === "completed"
                      ? "Completed"
                      : "Not started",
              )}
              </span>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function JobLoadingState() {
  const { t } = useEmployeeLanguage();
  return (
    <main
      className="mx-auto w-full max-w-4xl space-y-4 px-3 pb-32 pt-3 sm:px-5"
      role="status"
    >
      <div className="h-52 animate-pulse rounded-xl bg-muted/50 motion-reduce:animate-none" />
      <div className="h-24 animate-pulse rounded-xl bg-muted/50 motion-reduce:animate-none" />
      <p className="sr-only">{t("Loading job details...")}</p>
    </main>
  );
}

export default function EmployeeJobDetailsView() {
  const navigate = useNavigate();
  const { jobId = "" } = useParams<{ jobId: string }>();
  const { language, t } = useEmployeeLanguage();
  const [hasPendingSelections, setHasPendingSelections] = useState(false);
  const [isHoldDialogOpen, setIsHoldDialogOpen] = useState(false);
  const [holdReasonDraft, setHoldReasonDraft] = useState("");
  const acceptMutation = useAcceptJob();
  const startMutation = useStartJob();
  const holdMutation = useHoldJob();
  const jobQuery = useJob(jobId);
  const historyQuery = useJobHistory(jobId);
  const completedMaterialUsageQuery = useJobMaterialUsage(
    jobQuery.data &&
      ["COMPLETED", "VERIFIED", "APPROVED", "CLOSED"].includes(
        jobQuery.data.status,
      )
      ? jobId
      : "",
  );
  useEffect(() => {
    if (!hasPendingSelections) return;

    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const confirmInternalNavigation = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !(event.target instanceof Element)
      ) {
        return;
      }

      const link = event.target.closest<HTMLAnchorElement>("a[href]");
      if (
        !link ||
        (link.target && link.target !== "_self") ||
        link.hasAttribute("download")
      ) {
        return;
      }
      const destination = new URL(link.href, window.location.href);
      if (
        destination.origin !== window.location.origin ||
        (destination.pathname === window.location.pathname &&
          destination.search === window.location.search)
      ) {
        return;
      }
      if (!window.confirm(t("You have selected photos that have not been uploaded. Leave this job and discard them?"))) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    window.addEventListener("beforeunload", warnBeforeUnload);
    document.addEventListener("click", confirmInternalNavigation, true);
    return () => {
      window.removeEventListener("beforeunload", warnBeforeUnload);
      document.removeEventListener("click", confirmInternalNavigation, true);
    };
  }, [hasPendingSelections, t]);

  if (jobQuery.isLoading) return <JobLoadingState />;

  if (jobQuery.isError || !jobQuery.data) {
    const notFound =
      isAxiosError(jobQuery.error) && jobQuery.error.response?.status === 404;
    const apiMessage = isAxiosError<{ message?: string }>(jobQuery.error)
      ? jobQuery.error.response?.data?.message
      : undefined;
    const fallback = notFound
      ? "This job may have been removed."
      : "The job could not be loaded. Please try again.";
    return (
      <main className="mx-auto w-full max-w-3xl space-y-4 px-3 pb-8 pt-3 sm:px-5">
        <Button
          type="button"
          variant="ghost"
          className="min-h-11"
          onClick={() => navigate("/employee/jobs")}
        >
          <ArrowLeft aria-hidden="true" />
          {t("Back to Jobs")}
        </Button>
        <section
          className="max-w-xl space-y-3 border-l-2 border-destructive pl-4"
          role="alert"
        >
          <h1 className="font-semibold">{t(notFound ? "Job not found" : "Job details unavailable")}</h1>
          <p className="break-words text-sm leading-6 text-muted-foreground [overflow-wrap:anywhere]">
            {employeeErrorMessage(apiMessage || t(fallback), fallback, language, t)}
          </p>
          {!notFound && (
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => void jobQuery.refetch()}
              disabled={jobQuery.isFetching}
            >
              {jobQuery.isFetching ? t("Retrying...") : t("Retry")}
            </Button>
          )}
        </section>
      </main>
    );
  }

  const job = jobQuery.data;
  const refreshAdditionalWorkersJob = async () => {
    const refreshed = await jobQuery.refetch();
    return refreshed.isSuccess &&
      isValidAdditionalWorkersVersion(refreshed.data.__v);
  };
  const atm = getATM(job);
  const target = getEmployeeJobTargetDetails(job);
  const complaint =
    typeof job.complaintId === "object" && job.complaintId
      ? job.complaintId
      : null;
  const customer =
    typeof job.customerId === "object" && job.customerId
      ? job.customerId
      : null;
  const screen = getScreen(job.status);
  const isWorkScreen = screen === "in-progress" || screen === "on-hold";
  const progress = getEmployeeFieldworkProgress(job);
  const priorityLabel = `${job.priority[0].toUpperCase()}${job.priority.slice(1)}`;
  const history = historyQuery.data ?? EMPTY_HISTORY;
  const holdHistoryEntry =
    screen === "on-hold" && historyQuery.isSuccess
      ? getHoldHistoryEntry(history)
      : undefined;
  const recordedHoldReason =
    screen === "on-hold" && historyQuery.isSuccess
      ? getHoldReason(history)
      : "";
  const mutationPending =
    acceptMutation.isPending || startMutation.isPending || holdMutation.isPending;

  const runLifecycleAction = (
    mutation: typeof acceptMutation,
    successMessage: Parameters<typeof t>[0],
  ) => {
    if (mutationPending) return;
    mutation.mutate(
      { jobId: job._id },
      {
        onSuccess: () => toast.success(t(successMessage)),
        onError: (error) =>
          toast.error(
            employeeErrorMessage(
              isAxiosError<{ message?: string }>(error)
                ? error.response?.data?.message || "Could not update this job."
                : error instanceof Error
                  ? error.message
                  : "Could not update this job.",
              "Could not update this job.",
              language,
              t,
            ),
          ),
      },
    );
  };

  const runHoldAction = () => {
    if (
      mutationPending ||
      progress.before < EMPLOYEE_REQUIRED_PHOTOS_PER_TYPE
    ) {
      return;
    }
    holdMutation.mutate(
      { jobId: job._id, reason: holdReasonDraft.trim() || undefined },
      {
        onSuccess: () => {
          setIsHoldDialogOpen(false);
          setHoldReasonDraft("");
          toast.success(t("Job put on hold."));
        },
        onError: (error) =>
          toast.error(
            employeeErrorMessage(
              isAxiosError<{ message?: string }>(error)
                ? error.response?.data?.message || "Could not update this job."
                : error instanceof Error
                  ? error.message
                  : "Could not update this job.",
              "Could not update this job.",
              language,
              t,
            ),
          ),
      },
    );
  };

  const leaveForJobs = () => {
    if (
      hasPendingSelections &&
      !window.confirm(
        t("You have selected photos that have not been uploaded. Leave this job and discard them?"),
      )
    ) {
      return;
    }
    navigate("/employee/jobs");
  };

  return (
    <main
      className={`employee-job-workflow mx-auto w-full min-w-0 max-w-3xl ${screen === "in-progress" ? "pb-56" : "pb-32"} pt-3 ${employeeLanguageClasses(language, "space-y-5 px-3 sm:px-5", "space-y-4 px-3 sm:px-5")}`}
    >
      <Button
        type="button"
        variant="ghost"
        className="-ml-3 min-h-11"
        onClick={leaveForJobs}
      >
        <ArrowLeft aria-hidden="true" />
        {t("Back to Jobs")}
      </Button>

      <div
        className={
          isWorkScreen
            ? "min-w-0 space-y-4"
            : "min-w-0 space-y-4"
        }
      >
        <header
          className="min-w-0 overflow-hidden rounded-[24px] bg-[#0b2146] text-white"
        >
          <div className="p-4 sm:p-5">
            <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="break-words text-xs font-semibold uppercase tracking-[0.08em] text-slate-300 [overflow-wrap:anywhere]">
                  {t("Job ID")}: {job.jobId}
                </p>
                {job.jobNumber && job.jobNumber !== job.jobId && (
                  <p className="mt-1 break-words text-xs text-slate-300 [overflow-wrap:anywhere]">
                    {t("Job number")}: {job.jobNumber}
                  </p>
                )}
                <h1 className="mt-2 break-words text-2xl font-semibold leading-8 tracking-tight [overflow-wrap:anywhere]">
                  {job.title}
                </h1>
              </div>
              <Badge
                variant="outline"
                className={`max-w-full shrink-0 whitespace-normal border-white/20 bg-white/10 text-center leading-5 text-white [overflow-wrap:anywhere] ${getEmployeeJobStatusClassName(job.status).replace("text-primary", "text-white").replace("text-amber-900", "text-amber-100").replace("text-emerald-800", "text-emerald-100").replace("text-destructive", "text-red-200")}`}
              >
                {employeeJobStatusLabel(job.status, t)}
              </Badge>
            </div>
            <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2 text-sm text-slate-200">
              <span className="font-medium">
                {employeeDisplayLabel(formatJobWorkType(job.workType), t)}
                {job.workType === "ac" && job.acSubType
                  ? ` · ${employeeDisplayLabel(formatAcSubType(job.acSubType), t)}`
                  : ""}
              </span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span className="rounded-full border border-white/10 bg-white/10 px-2 py-1 capitalize">
                {t("Priority")}: {employeeDisplayLabel(priorityLabel, t)}
              </span>
            </div>
          </div>

          <section className="min-w-0 border-t border-white/10 bg-white/[0.06] px-4 py-3 sm:px-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <MapPin className="size-4 shrink-0 text-blue-300" aria-hidden="true" />
              {t(target.type === "BRANCH" ? "Branch Information" : "ATM Information")}
            </h2>
            <p className="mt-2 break-words text-base font-semibold leading-6 [overflow-wrap:anywhere]">
              {target.type === "BRANCH"
                ? target.name || target.identity || t("Not available")
                : target.identity || t("Not available")}
            </p>
            {target.type === "BRANCH" &&
              target.name &&
              target.identity && (
                <p className="mt-1 break-words text-sm leading-5 text-slate-300 [overflow-wrap:anywhere]">
                  {t("Branch code")}: {target.identity}
                </p>
              )}
            {target.type === "ATM" && target.name && (
              <p className="mt-1 break-words text-sm leading-5 text-slate-300 [overflow-wrap:anywhere]">
                {target.name}
              </p>
            )}
            {(target.address || target.city || target.bankName) && (
              <div className="mt-1 space-y-0.5 text-sm text-slate-300">
                {target.address && (
                  <p className="break-words leading-5 [overflow-wrap:anywhere]">
                    {target.address}
                  </p>
                )}
                {target.city && (
                  <p className="break-words leading-5 [overflow-wrap:anywhere]">
                    {target.city}
                  </p>
                )}
                {target.bankName && (
                  <p className="break-words leading-5 [overflow-wrap:anywhere]">
                    {t("Bank")}: {target.bankName}
                  </p>
                )}
              </div>
            )}
          </section>
        </header>
        {screen === "completed" && (
          <section
            aria-labelledby="employee-job-completed-title"
            className="overflow-hidden rounded-[24px] border border-emerald-200 bg-white dark:border-emerald-900/60 dark:bg-slate-950/40"
          >
            <div className="flex items-start gap-4 bg-emerald-50 p-4 dark:bg-emerald-950/30 sm:p-5">
              <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-emerald-600 text-white">
                <Check className="size-6" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h2
                  id="employee-job-completed-title"
                  className="text-xl font-bold tracking-tight text-slate-950 dark:text-slate-100"
                >
                  {t("Job completed successfully.")}
                </h2>
                <p className="mt-1 break-words text-sm text-slate-600 dark:text-slate-300 [overflow-wrap:anywhere]">
                  {job.title}
                </p>
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4 sm:p-5">
              <div className="min-w-0 rounded-xl bg-slate-50 p-3 dark:bg-slate-900">
                <dt className="text-xs text-muted-foreground">
                  {t("Completed at")}
                </dt>
                <dd className="mt-1 break-words text-sm font-semibold [overflow-wrap:anywhere]">
                  {formatDate(job.completedAt, language) || t("Not available")}
                </dd>
              </div>
              <div className="min-w-0 rounded-xl bg-slate-50 p-3 dark:bg-slate-900">
                <dt className="text-xs text-muted-foreground">
                  {t("Total photos")}
                </dt>
                <dd className="mt-1 text-sm font-semibold tabular-nums">
                  {progress.uploaded}/{progress.required}
                </dd>
              </div>
              <div className="min-w-0 rounded-xl bg-slate-50 p-3 dark:bg-slate-900">
                <dt className="text-xs text-muted-foreground">
                  {t("Materials Used")}
                </dt>
                <dd className="mt-1 text-sm font-semibold tabular-nums">
                  {completedMaterialUsageQuery.isSuccess
                    ? completedMaterialUsageQuery.data.length
                    : t("Not available")}
                </dd>
              </div>
              <div className="min-w-0 rounded-xl bg-slate-50 p-3 dark:bg-slate-900">
                <dt className="text-xs text-muted-foreground">
                  {t("Additional Workers")}
                </dt>
                <dd className="mt-1 text-sm font-semibold tabular-nums">
                  {job.additionalWorkers?.length ?? 0}
                </dd>
              </div>
            </dl>
          </section>
        )}
        {screen !== "in-progress" && <WorkflowProgress job={job} />}
      </div>

      {screen !== "in-progress" && (
        <EmployeeAdditionalWorkersSection
          job={job}
          onRefreshLatest={refreshAdditionalWorkersJob}
        />
      )}

      {screen === "in-progress" && (
        <section aria-labelledby="employee-evidence-progress" className="space-y-2">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="employee-evidence-progress" className="text-sm font-semibold">
              {t("Fieldwork progress")}
            </h2>
            <span className="text-sm tabular-nums text-muted-foreground">
              {progress.uploaded}/{progress.required}
            </span>
          </div>
          <div
            className="h-1.5 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-label={t("Fieldwork progress")}
            aria-valuemin={0}
            aria-valuemax={progress.required}
            aria-valuenow={progress.uploaded}
          >
            <div
              className="h-full bg-primary transition-[width] motion-reduce:transition-none"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            {t("{count} of {required} photos uploaded", {
              count: progress.uploaded,
              required: progress.required,
            })}
          </p>
        </section>
      )}

      {screen === "accepted" && job.acceptedAt && (
        <p className="text-sm text-muted-foreground">
          {t("Accepted on")}: {formatDate(job.acceptedAt, language)}
        </p>
      )}

      {screen === "on-hold" && (
        <section className="overflow-hidden rounded-[24px] border border-amber-200 bg-white dark:border-amber-900/60 dark:bg-slate-950/40">
          <div className="flex items-start gap-4 bg-amber-50 p-4 dark:bg-amber-950/30 sm:p-5">
            <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200">
              <Pause className="size-6" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="text-xl font-bold tracking-tight text-slate-950 dark:text-slate-100">
                {t("Work is safely paused")}
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                {t("Your saved job information and photos are preserved.")}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4 sm:p-5">
            <div className="min-w-0 rounded-xl bg-slate-50 p-3 dark:bg-slate-900">
              <p className="text-xs text-muted-foreground">{t("Job ID")}</p>
              <p className="mt-1 break-words text-sm font-semibold [overflow-wrap:anywhere]">
                {job.jobId}
              </p>
            </div>
            <div className="min-w-0 rounded-xl bg-slate-50 p-3 dark:bg-slate-900">
              <p className="text-xs text-muted-foreground">
                {t(
                  target.type === "BRANCH"
                    ? "Branch Information"
                    : "ATM Information",
                )}
              </p>
              <p className="mt-1 break-words text-sm font-semibold [overflow-wrap:anywhere]">
                {target.identity || target.name || t("Not available")}
              </p>
            </div>
            <div className="min-w-0 rounded-xl bg-slate-50 p-3 dark:bg-slate-900">
              <p className="text-xs text-muted-foreground">{t("Paused at")}</p>
              <p className="mt-1 break-words text-sm font-semibold [overflow-wrap:anywhere]">
                {formatDate(holdHistoryEntry?.performedAt, language) ||
                  t("Not available")}
              </p>
            </div>
            <div className="min-w-0 rounded-xl bg-slate-50 p-3 dark:bg-slate-900">
              <p className="text-xs text-muted-foreground">
                {t("Photo evidence")}
              </p>
              <p className="mt-1 break-words text-sm font-semibold tabular-nums [overflow-wrap:anywhere]">
                {t("{count} of {required} photos uploaded", {
                  count: progress.uploaded,
                  required: progress.required,
                })}
              </p>
            </div>
          </div>
          <div className="space-y-4 px-4 pb-4 sm:px-5 sm:pb-5">
            <div className="space-y-1">
              <p className="text-sm font-semibold">{t("Hold Reason")}</p>
              {historyQuery.isLoading ? (
                <p role="status" className="text-sm text-muted-foreground">
                  {t("Loading history...")}
                </p>
              ) : historyQuery.isError ? (
                <div className="space-y-2">
                  <p role="alert" className="text-sm text-destructive">
                    {t("Unable to load job history.")}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    onClick={() => void historyQuery.refetch()}
                    disabled={historyQuery.isFetching}
                  >
                    {historyQuery.isFetching ? t("Retrying...") : t("Retry")}
                  </Button>
                </div>
              ) : (
                <p className="break-words text-sm leading-6 text-muted-foreground [overflow-wrap:anywhere]">
                  {recordedHoldReason || t("No hold reason was recorded.")}
                </p>
              )}
            </div>
            <div className="space-y-2">
              <p className="text-sm font-semibold">{t("Remaining work")}</p>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl bg-background/80 p-3">
                  <p className="text-xs text-muted-foreground">
                    {t("Before photos")}
                  </p>
                  <p className="mt-1 text-lg font-semibold tabular-nums">
                    {progress.before}/{EMPLOYEE_REQUIRED_PHOTOS_PER_TYPE}
                  </p>
                </div>
                <div className="rounded-xl bg-background/80 p-3">
                  <p className="text-xs text-muted-foreground">
                    {t("After photos")}
                  </p>
                  <p className="mt-1 text-lg font-semibold tabular-nums">
                    {progress.after}/{EMPLOYEE_REQUIRED_PHOTOS_PER_TYPE}
                  </p>
                </div>
              </div>
              <p className="rounded-xl bg-background/80 p-3 text-sm text-muted-foreground">
                {t("Get your current location to complete this job.")}
              </p>
            </div>
          </div>
        </section>
      )}

      {job.description && screen !== "in-progress" && (
        <section className="space-y-2 rounded-xl border bg-card p-4 sm:p-5">
          <h2 className="text-sm font-semibold">{t("Description")}</h2>
          <p className="whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground [overflow-wrap:anywhere]">
            {job.description}
          </p>
        </section>
      )}

      {(complaint || screen === "accepted") && screen !== "in-progress" && (
        <section className="space-y-2 rounded-xl border bg-card p-4 sm:p-5">
          <h2 className="text-sm font-semibold">{t("Complaint")}</h2>
          {complaint?.complaintNumber && (
            <p className="text-xs text-muted-foreground">
              {complaint.complaintNumber}
            </p>
          )}
          {complaint?.title && <p className="text-sm font-medium">{complaint.title}</p>}
          {complaint?.description && (
            <p className="whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground [overflow-wrap:anywhere]">
              {complaint.description}
            </p>
          )}
          {!complaint && (
            <p className="text-sm text-muted-foreground">
              {t("No complaint is linked to this job.")}
            </p>
          )}
        </section>
      )}

      {screen === "in-progress" && (
        <div id="employee-fieldwork" className="scroll-mt-4">
          <EmployeeFieldWorkPanel
            job={job}
            resetCompletionContextOnJobChange
            enableWizard
            onPendingSelectionChange={setHasPendingSelections}
            onRequestHold={() => setIsHoldDialogOpen(true)}
            holdDisabled={
              progress.before < EMPLOYEE_REQUIRED_PHOTOS_PER_TYPE
            }
            holdPending={holdMutation.isPending}
            workDescription={
              job.description || complaint ? (
                <section className="space-y-4">
                  {job.description && (
                    <div className="space-y-2">
                      <h3 className="text-sm font-semibold">{t("Description")}</h3>
                      <p className="whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground [overflow-wrap:anywhere]">
                        {job.description}
                      </p>
                    </div>
                  )}
                  {complaint && (
                    <div className="space-y-2">
                      <h3 className="text-sm font-semibold">{t("Complaint")}</h3>
                      {complaint.title && (
                        <p className="text-sm font-medium">{complaint.title}</p>
                      )}
                      {complaint.description && (
                        <p className="whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground [overflow-wrap:anywhere]">
                          {complaint.description}
                        </p>
                      )}
                    </div>
                  )}
                </section>
              ) : null
            }
            additionalWorkers={
              <EmployeeAdditionalWorkersSection
                job={job}
                onRefreshLatest={refreshAdditionalWorkersJob}
              />
            }
            materials={
              <EmployeeMaterialUsageSection
                job={job}
                showEmpty
                hideUsageHeading
              />
            }
          />
        </div>
      )}

      {screen === "on-hold" && (
        <>
          <JobPhotoGallery
            beforePhotos={job.beforePhotos}
            afterPhotos={job.afterPhotos}
            compact
            showCounts={false}
          />
          <EmployeeMaterialUsageSection job={job} showEmpty />
        </>
      )}

      {canLoadEmployeeMaterialUsage(job.status) &&
        screen !== "in-progress" &&
        screen !== "on-hold" &&
        screen !== "completed" && (
          <EmployeeMaterialUsageSection job={job} />
        )}

      {screen !== "in-progress" &&
        screen !== "on-hold" &&
        screen !== "completed" &&
        [...(job.beforePhotos ?? []), ...(job.afterPhotos ?? [])].some(
          (photo) => Boolean(photo?.url || photo?.thumbnailUrl),
        ) && (
          <JobPhotoGallery
            beforePhotos={job.beforePhotos}
            afterPhotos={job.afterPhotos}
            compact
          />
        )}

      {screen === "completed" && (
        <>
          <section className="space-y-2 border-y border-border py-4">
            {job.completedAt && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Clock3 className="size-4 shrink-0" aria-hidden="true" />
                {t("Completed at")}: {formatDate(job.completedAt, language)}
              </p>
            )}
            {job.gpsValidated === true && (
              <p className="flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-300">
                <Check className="size-4 shrink-0" aria-hidden="true" />
                {t("Validated")}
              </p>
            )}
          </section>
          <JobPhotoGallery
            beforePhotos={job.beforePhotos}
            afterPhotos={job.afterPhotos}
            compact
          />
          <EmployeeMaterialUsageSection job={job} showEmpty />
        </>
      )}

      {job.recurringMaintenance?.source === "RECURRING" && (
        <details className="border-t border-border py-3">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {t("Recurring Maintenance")}
          </summary>
          <dl className="pt-2">
            <DetailRow
              label={t("Type")}
              value={employeeDisplayLabel(
                job.recurringMaintenance.maintenanceType
                  .toLowerCase()
                  .split("_")
                  .map((part) => part[0].toUpperCase() + part.slice(1))
                  .join(" "),
                t,
              )}
            />
            <DetailRow
              label={t("Scheduled date")}
              value={
                formatScheduledDate(job.recurringMaintenance.scheduledDate, language) ||
                t("Not available")
              }
            />
          </dl>
        </details>
      )}

      <details className="border-t border-border py-3">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {t("Assignment")}
        </summary>
        <dl className="pt-2">
          <DetailRow
            label={t("Employee")}
            value={getPersonName(
              typeof job.assignedEmployeeId === "object"
                ? job.assignedEmployeeId
                : null,
            )}
          />
          <DetailRow
            label={t("Employee code")}
            value={
              typeof job.assignedEmployeeId === "object"
                ? job.assignedEmployeeId?.employeeCode
                : null
            }
          />
          <DetailRow
            label={t("Phone")}
            value={
              typeof job.assignedEmployeeId === "object"
                ? job.assignedEmployeeId?.phoneNumber
                : null
            }
          />
          <DetailRow
            label={t("Assigned at")}
            value={formatDate(job.assignedAt, language)}
          />
          <DetailRow
            label={t("Assigned by")}
            value={getPersonName(
              typeof job.assignedBy === "object" ? job.assignedBy : null,
            )}
          />
        </dl>
      </details>

      <details className="border-t border-border py-3">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {t("Customer")}
        </summary>
        <dl className="pt-2">
          <DetailRow label={t("Name")} value={customer?.customerName} />
          <DetailRow label={t("Email")} value={customer?.customerEmail} />
          <DetailRow label={t("Phone")} value={customer?.customerPhone} />
        </dl>
      </details>

      <details className="border-t border-border py-3">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {t("Lifecycle dates")}
        </summary>
        <dl className="pt-2">
          {(
            [
              ["Created", job.createdAt],
              ["Assigned", job.assignedAt],
              ["Accepted", job.acceptedAt],
              ["Started", job.startedAt],
              ["Completed", job.completedAt],
              ["Verified", job.verifiedAt],
              ["Approved", job.approvedAt],
              ["Closed", job.closedAt],
              ["Rejected", job.rejectedAt],
              ["Cancelled", job.cancelledAt],
            ] as const
          ).map(([label, date]) => (
            <DetailRow
              key={label}
              label={t(label)}
              value={formatDate(date, language)}
            />
          ))}
        </dl>
      </details>

      <details className="border-t border-border py-3">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {t("Audit")}
        </summary>
        <dl className="pt-2">
          <DetailRow
            label={t("Created by")}
            value={getPersonName(
              typeof job.createdBy === "object" ? job.createdBy : null,
            )}
          />
          <DetailRow
            label={t("Updated by")}
            value={getPersonName(
              typeof job.updatedBy === "object" ? job.updatedBy : null,
            )}
          />
          <DetailRow
            label={t("Updated")}
            value={formatDate(job.updatedAt, language)}
          />
        </dl>
      </details>

      {(job.employeeRemarks ||
        job.adminRemarks ||
        job.rejectionReason ||
        job.cancellationReason ||
        job.isReassigned ||
        (job.reassignmentHistory?.length ?? 0) > 0) && (
        <details className="border-t border-border py-3">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {t("Notes and reassignment")}
          </summary>
          <dl className="pt-2">
            {job.employeeRemarks && (
              <DetailRow
                label={t("Employee remarks")}
                value={job.employeeRemarks}
              />
            )}
            {job.adminRemarks && (
              <DetailRow label={t("Admin remarks")} value={job.adminRemarks} />
            )}
            {job.rejectionReason && (
              <DetailRow
                label={t("Rejection reason")}
                value={job.rejectionReason}
              />
            )}
            {job.cancellationReason && (
              <DetailRow
                label={t("Cancellation reason")}
                value={job.cancellationReason}
              />
            )}
            {job.cancelledBy && (
              <DetailRow
                label={t("Cancelled by")}
                value={getPersonName(
                  typeof job.cancelledBy === "object"
                    ? job.cancelledBy
                    : null,
                )}
              />
            )}
            {job.isReassigned && (
              <DetailRow
                label={t("Reassigned")}
                value={job.reassignmentReason || t("Yes")}
              />
            )}
            {job.previousJobId && (
              <DetailRow
                label={t("Previous job ID")}
                value={job.previousJobId}
              />
            )}
          </dl>
          {job.reassignmentHistory?.map((entry, index) => (
            <div
              key={`${entry.reassignedAt || index}-${index}`}
              className="space-y-1 break-words border-t border-border py-3 text-sm [overflow-wrap:anywhere]"
            >
              <p>
                {getPersonName(
                  typeof entry.fromEmployee === "object"
                    ? entry.fromEmployee
                    : null,
                ) || t("Not available")}
                {" → "}
                {getPersonName(
                  typeof entry.toEmployee === "object"
                    ? entry.toEmployee
                    : null,
                ) || t("Not available")}
              </p>
              <p className="text-muted-foreground">
                {entry.reason || t("Not available")}
                {" · "}
                {formatDate(entry.reassignedAt, language) ||
                  t("Not available")}
              </p>
              {entry.reassignedBy && (
                <p className="text-xs text-muted-foreground">
                  {t("Reassigned by")}{" "}
                  {getPersonName(
                    typeof entry.reassignedBy === "object"
                      ? entry.reassignedBy
                      : null,
                  ) || t("Not available")}
                </p>
              )}
            </div>
          ))}
        </details>
      )}

      <details className="group border-t border-border py-3">
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {t("Job History")}
            <span className="text-xs font-normal text-muted-foreground">
              {history.length}
            </span>
          </summary>
          <div className="pt-3">
            {historyQuery.isLoading ? (
              <p role="status" className="text-sm text-muted-foreground">
                {t("Loading history...")}
              </p>
            ) : historyQuery.isError ? (
              <div className="space-y-2">
                <p role="alert" className="text-sm text-destructive">
                  {t("Unable to load job history.")}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => void historyQuery.refetch()}
                  disabled={historyQuery.isFetching}
                >
                  {historyQuery.isFetching ? t("Retrying...") : t("Retry")}
                </Button>
              </div>
            ) : history.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t("No history available.")}
              </p>
            ) : (
              <ol className="divide-y divide-border">
                {history.map((entry) => {
                  const actor =
                    [
                      entry.performedBy?.firstName,
                      entry.performedBy?.lastName,
                    ]
                      .filter(Boolean)
                      .join(" ") || t("Unknown user");
                  const details = formatHistoryDetailLines(
                    entry.action,
                    entry.details,
                    t,
                    (label) => employeeDisplayLabel(label, t),
                    { identifier: atm?.atmId, documentId: atm?._id },
                  );
                  return (
                    <li key={entry._id} className="space-y-1 py-3">
                      <div className="flex flex-wrap justify-between gap-2">
                        <p className="text-sm font-medium">
                          {getHistoryActionLabel(entry, t)}
                        </p>
                        <time className="text-xs text-muted-foreground">
                          {formatDate(entry.performedAt, language)}
                        </time>
                      </div>
                      {entry.fromStatus && entry.toStatus && (
                        <p className="text-xs text-muted-foreground">
                          {employeeJobStatusLabel(entry.fromStatus, t)} →{" "}
                          {employeeJobStatusLabel(entry.toStatus, t)}
                        </p>
                      )}
                      <p className="text-xs text-muted-foreground">
                        {t("Performed by: {name}", { name: actor })}
                      </p>
                      {entry.performedBy?.userType && (
                        <p className="text-xs text-muted-foreground">
                          {t("Role: {role}", {
                            role: employeeDisplayLabel(
                              `${entry.performedBy.userType[0].toUpperCase()}${entry.performedBy.userType.slice(1)}`,
                              t,
                            ),
                          })}
                        </p>
                      )}
                      {details.map((detail, index) => (
                        <p
                          key={`${entry._id}-${index}`}
                          className="break-words text-xs text-muted-foreground [overflow-wrap:anywhere]"
                        >
                          {detail}
                        </p>
                      ))}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
      </details>

      {screen !== "other" && screen !== "in-progress" && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/90 bg-white/95 p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] shadow-[0_-8px_24px_rgba(15,23,42,0.08)] backdrop-blur-sm dark:border-slate-800 dark:bg-slate-950/95">
          <div className="mx-auto w-full max-w-3xl">
            {(screen === "assigned" || screen === "accepted") && (
              <Button
                type="button"
                className={`min-h-12 w-full whitespace-normal ${employeeLanguageClasses(language, "", "h-auto leading-5")}`}
                aria-busy={screen === "assigned" ? acceptMutation.isPending : startMutation.isPending}
                disabled={mutationPending}
                onClick={() =>
                  screen === "assigned"
                    ? runLifecycleAction(acceptMutation, "Job accepted.")
                    : runLifecycleAction(startMutation, "Job started.")
                }
              >
                {(acceptMutation.isPending || startMutation.isPending) ? (
                  <LoaderCircle className="animate-spin" aria-hidden="true" />
                ) : screen === "assigned" ? (
                  <Check aria-hidden="true" />
                ) : (
                  <Play aria-hidden="true" />
                )}
                {t(
                  screen === "assigned"
                    ? acceptMutation.isPending
                      ? "Accepting..."
                      : "Accept Job"
                    : startMutation.isPending
                      ? "Starting..."
                      : "Start Job",
                )}
              </Button>
            )}
            {screen === "on-hold" && (
              <Button
                type="button"
                className={`min-h-12 w-full whitespace-normal ${employeeLanguageClasses(language, "", "h-auto leading-5")}`}
                aria-busy={startMutation.isPending}
                disabled={mutationPending}
                onClick={() =>
                  runLifecycleAction(startMutation, "Job resumed.")
                }
              >
                {startMutation.isPending ? (
                  <LoaderCircle className="animate-spin" aria-hidden="true" />
                ) : (
                  <Play aria-hidden="true" />
                )}
                {t(startMutation.isPending ? "Resuming..." : "Resume Job")}
              </Button>
            )}
            {screen === "completed" && (
              <Button
                type="button"
                variant="outline"
                className="min-h-12 w-full"
                onClick={() => navigate("/employee/jobs")}
              >
                <ArrowLeft aria-hidden="true" />
                {t("Back to Jobs")}
              </Button>
            )}
          </div>
        </div>
      )}

      <Dialog
        open={isHoldDialogOpen}
        onOpenChange={(open) => {
          if (!holdMutation.isPending) setIsHoldDialogOpen(open);
        }}
      >
        <DialogContent className="max-h-[95dvh] w-[calc(100vw-1rem)] max-w-lg overflow-y-auto">
          <DialogTitle>{t("Put this job on hold?")}</DialogTitle>
          <DialogDescription className="mt-2">
            {t("Only saved photos, work details, materials, and additional worker records are preserved. Unsaved form entries and selected photos may be lost. Resume the job to start again at GPS verification.")}
          </DialogDescription>
          {hasPendingSelections && (
            <p
              className="mt-4 break-words text-sm text-destructive [overflow-wrap:anywhere]"
              role="alert"
            >
              {t("Selected photos have not been uploaded and will be discarded when this job is put on hold.")}
            </p>
          )}
          <div className="mt-4 space-y-2">
            <label
              htmlFor="employee-hold-reason"
              className="text-sm font-medium"
            >
              {t("Hold reason (optional)")}
            </label>
            <textarea
              id="employee-hold-reason"
              value={holdReasonDraft}
              onChange={(event) => setHoldReasonDraft(event.currentTarget.value)}
              maxLength={500}
              rows={3}
              className="w-full min-w-0 resize-y rounded-md border border-input bg-background px-3 py-2 text-sm leading-6 outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={holdMutation.isPending}
              onClick={() => setIsHoldDialogOpen(false)}
            >
              {t("Cancel")}
            </Button>
            <Button
              type="button"
              className="min-h-11 whitespace-normal"
              disabled={
                holdMutation.isPending ||
                progress.before < EMPLOYEE_REQUIRED_PHOTOS_PER_TYPE
              }
              onClick={runHoldAction}
            >
              {holdMutation.isPending && (
                <LoaderCircle className="animate-spin" aria-hidden="true" />
              )}
              {t("Put Job On Hold")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </main>
  );
}
