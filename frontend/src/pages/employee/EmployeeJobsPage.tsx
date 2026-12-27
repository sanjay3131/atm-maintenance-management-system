import { useState } from "react";
import { isAxiosError } from "axios";
import {
  ChevronLeft,
  ChevronRight,
  Search,
} from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/features/auth/auth-context";
import EmployeeAvatar from "@/features/employees/components/EmployeeAvatar";
import { useMyEmployeeProfile } from "@/features/employees/hooks/useMyEmployeeProfile";
import { useMyJobs } from "@/features/jobs/hooks/useMyJobs";
import type {
  JobPriority,
  JobStatus,
} from "@/features/jobs/types/job.types";
import {
  employeeDisplayLabel,
  employeeJobStatusLabel,
  employeeLanguageClasses,
  useEmployeeLanguage,
} from "@/features/employee-portal/i18n";
import {
  EMPLOYEE_JOB_STATUSES,
  getEmployeeJobStatusClassName,
  getEmployeeJobsPage,
  getEmployeeJobsStatusChange,
  parseEmployeeJobStatusFilter,
} from "@/features/jobs/utils/employeeJobs.utils";
import { getEmployeeJobTargetDetails } from "@/features/jobs/utils/employeeJobTarget.utils";
import {
  formatAcSubType,
  formatJobWorkType,
} from "@/features/jobs/utils/jobWorkType.utils";

const ALL_STATUSES = "ALL";
const PAGE_SIZE = 10;
const jobStatuses = EMPLOYEE_JOB_STATUSES;
const quickStatusFilters = [
  { value: ALL_STATUSES, label: "All" },
  { value: "PENDING", label: "Pending" },
  { value: "IN_PROGRESS", label: "In progress" },
] as const;

function formatLabel(
  value: string | undefined,
  t: ReturnType<typeof useEmployeeLanguage>["t"],
) {
  if (!value) return t("Not available");
  if (jobStatuses.includes(value as JobStatus)) {
    return employeeJobStatusLabel(value, t);
  }
  const formatted = value
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
  const labels: Record<string, Parameters<typeof t>[0]> = {
    "Daily Cleaning": "Daily Cleaning",
    "Weekly Mopping": "Weekly Mopping",
    Repair: "Repair",
    Maintenance: "Maintenance",
    Installation: "Installation",
    Inspection: "Inspection",
    Emergency: "Emergency",
    Low: "Low",
    Medium: "Medium",
    High: "High",
    Critical: "Critical",
  };
  return labels[formatted] ? t(labels[formatted]) : formatted;
}

function getPriorityVariant(priority: JobPriority) {
  if (priority === "critical" || priority === "high") {
    return "destructive" as const;
  }
  if (priority === "low") return "secondary" as const;
  return "outline" as const;
}

function getErrorMessage(
  error: unknown,
  fallback: string,
  language: "ta" | "en",
  t: ReturnType<typeof useEmployeeLanguage>["t"],
) {
  if (isAxiosError<{ message?: string }>(error)) {
    return employeeDisplayLabel(
      language === "en" ? error.response?.data?.message || fallback : fallback,
      t,
    );
  }
  return language === "en" && error instanceof Error
    ? employeeDisplayLabel(error.message, t)
    : fallback;
}

function JobsSkeleton({ label }: { label: string }) {
  return (
    <div className="grid gap-4 xl:grid-cols-2" role="status">
      {Array.from({ length: 4 }, (_, index) => (
        <div
          key={index}
          className="min-h-64 animate-pulse rounded-2xl border bg-card motion-reduce:animate-none"
        />
      ))}
      <p className="sr-only">{label}</p>
    </div>
  );
}

function getEmployeeGreetingKey(hour: number) {
  if (hour < 12) return "Good morning, {name}" as const;
  if (hour < 18) return "Good afternoon, {name}" as const;
  return "Good evening, {name}" as const;
}

function JobsPageHeader({
  firstName,
  avatarName,
  avatarUrl,
  assignedJobCount,
  language,
}: {
  firstName: string;
  avatarName: string;
  avatarUrl?: string | null;
  assignedJobCount?: number;
  language: "ta" | "en";
}) {
  const { t } = useEmployeeLanguage();
  const today = new Date();
  const dateLabel = today.toLocaleDateString(
    language === "ta" ? "ta-IN" : "en-IN",
    { weekday: "long", day: "numeric", month: "long" },
  );

  return (
    <header className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-primary">{dateLabel}</p>
        <h1 className="mt-1 min-w-0 break-words text-2xl font-semibold tracking-tight sm:text-3xl [overflow-wrap:anywhere]">
          {firstName
            ? t(getEmployeeGreetingKey(today.getHours()), { name: firstName })
            : t("My Jobs")}
        </h1>
      </div>
      <div className="flex min-w-0 items-center justify-between gap-3 sm:justify-end">
        {assignedJobCount !== undefined && (
          <p className="min-w-0 break-words text-sm text-muted-foreground [overflow-wrap:anywhere]">
            {t("Assigned jobs: {count}", {
              count: assignedJobCount.toLocaleString(
                language === "ta" ? "ta-IN" : "en-IN",
              ),
            })}
          </p>
        )}
        <EmployeeAvatar
          name={avatarName || firstName || "Employee"}
          avatarUrl={avatarUrl}
          className="size-11 border-slate-950 bg-slate-950 text-sm text-white dark:border-slate-200 dark:bg-slate-200 dark:text-slate-950"
        />
      </div>
    </header>
  );
}

export default function EmployeeJobsPage() {
  const navigate = useNavigate();
  const { t, language } = useEmployeeLanguage();
  const { user } = useAuth();
  const profileQuery = useMyEmployeeProfile();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedStatus = searchParams.get("status");
  const parsedStatus = parseEmployeeJobStatusFilter(requestedStatus);
  const status =
    parsedStatus.kind === "valid" ? parsedStatus.status : ALL_STATUSES;
  const hasInvalidStatus = parsedStatus.kind === "invalid";
  const [search, setSearch] = useState("");
  const [paginationState, setPaginationState] = useState({
    status: requestedStatus,
    page: 1,
  });
  const page = getEmployeeJobsPage(
    paginationState.status,
    requestedStatus,
    paginationState.page,
  );
  const { data, isLoading, isError, error, refetch, isFetching } = useMyJobs({
    page,
    limit: PAGE_SIZE,
    ...(status !== ALL_STATUSES ? { status } : {}),
  }, !hasInvalidStatus);
  const jobs = data?.jobs ?? [];
  const pagination = data?.pagination;
  const statusCounts = data?.statusCounts ?? {};
  const assignedJobCount = Object.values(statusCounts).reduce(
    (total, count) => total + (count ?? 0),
    0,
  );
  const firstName = user?.firstName.trim() ?? "";
  const avatarName = [user?.firstName, user?.lastName]
    .filter((name): name is string => Boolean(name?.trim()))
    .join(" ");
  const pageHeader = (
    <JobsPageHeader
      firstName={firstName}
      avatarName={avatarName}
      avatarUrl={profileQuery.data?.user?.avatar}
      assignedJobCount={data ? assignedJobCount : undefined}
      language={language}
    />
  );

  const updateStatus = (nextStatus: JobStatus | typeof ALL_STATUSES) => {
    const change = getEmployeeJobsStatusChange(nextStatus, page);
    setPaginationState({
      status: change.status === ALL_STATUSES ? null : change.status,
      page: change.page,
    });
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (change.status === ALL_STATUSES) next.delete("status");
      else next.set("status", change.status);
      return next;
    });
  };

  const clearStatusFilter = () => updateStatus(ALL_STATUSES);

  if (hasInvalidStatus) {
    return (
      <main
        className={`employee-job-workflow min-w-0 text-foreground ${employeeLanguageClasses(language, "px-3 py-3 sm:px-5 sm:py-5 lg:px-8 lg:py-7", "px-2 py-3 sm:px-4 sm:py-5 lg:px-6 lg:py-6")}`}
      >
        <div className="mx-auto max-w-6xl min-w-0 space-y-5">
          {pageHeader}
          <div
            className="flex min-w-0 flex-col gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950 sm:flex-row sm:items-center sm:justify-between dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100"
            role="alert"
          >
            <p className="min-w-0 break-words text-sm leading-6">
              {t("The requested status filter is invalid.")}
            </p>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 h-auto whitespace-normal leading-5"
              onClick={clearStatusFilter}
            >
              {t("Clear status filter")}
            </Button>
          </div>
        </div>
      </main>
    );
  }

  const searchTerm = search.trim().toLowerCase();
  const visibleJobs = jobs.filter((job) => {
    if (!searchTerm) return true;
    const target = getEmployeeJobTargetDetails(job);
    return [
      job.jobId,
      job.jobNumber,
      job.title,
      target.identity,
      target.name,
      target.address,
      target.city,
      target.bankName,
    ]
      .filter((value): value is string => Boolean(value))
      .some((value) => value.toLowerCase().includes(searchTerm));
  });

  if (isLoading) {
    return (
      <main
        className={`employee-job-workflow min-w-0 text-foreground ${employeeLanguageClasses(language, "px-3 py-3 sm:px-5 sm:py-5 lg:px-8 lg:py-7", "px-2 py-3 sm:px-4 sm:py-5 lg:px-6 lg:py-6")}`}
      >
        <div className="mx-auto max-w-6xl min-w-0 space-y-5">
          {pageHeader}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-hidden="true">
            {Array.from({ length: 4 }, (_, index) => (
              <div
                key={index}
                className="h-20 animate-pulse rounded-xl border bg-card motion-reduce:animate-none"
              />
            ))}
          </div>
          <JobsSkeleton label={t("Loading your jobs...")} />
        </div>
      </main>
    );
  }

  if (isError) {
    return (
      <main
        className={`employee-job-workflow min-w-0 text-foreground ${employeeLanguageClasses(language, "px-3 py-3 sm:px-5 sm:py-5 lg:px-8 lg:py-7", "px-2 py-3 sm:px-4 sm:py-5 lg:px-6 lg:py-6")}`}
      >
        <div className="mx-auto max-w-6xl min-w-0 space-y-5">
          {pageHeader}
          <div
            className="mx-auto w-full max-w-xl rounded-2xl border border-destructive/30 bg-card p-5"
            role="alert"
          >
            <p className="font-medium text-destructive">
              {t("Could not load your jobs.")}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {getErrorMessage(error, t("Could not load your jobs."), language, t)}
            </p>
            <Button
              type="button"
              variant="outline"
              className="mt-4 min-h-11"
              onClick={() => void refetch()}
              disabled={isFetching}
            >
              {isFetching ? t("Retrying...") : t("Retry")}
            </Button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className={`employee-job-workflow min-w-0 text-foreground ${employeeLanguageClasses(language, "px-3 py-3 sm:px-5 sm:py-5 lg:px-8 lg:py-7", "px-2 py-3 sm:px-4 sm:py-5 lg:px-6 lg:py-6")}`}>
      <div className={`mx-auto max-w-6xl min-w-0 ${employeeLanguageClasses(language, "space-y-6", "space-y-5")}`}>
        {pageHeader}

        <section
          aria-label={t("Job status summary")}
          className="grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-4"
        >
          {(["ASSIGNED", "ACCEPTED", "IN_PROGRESS", "COMPLETED"] as const).map(
            (jobStatus) => (
              <div
                key={jobStatus}
                className={`min-w-0 rounded-2xl p-3.5 sm:p-4 ${
                  jobStatus === "ASSIGNED"
                    ? "bg-amber-50 text-amber-950 dark:bg-amber-950/30 dark:text-amber-100"
                    : jobStatus === "IN_PROGRESS"
                      ? "bg-blue-50 text-blue-950 dark:bg-blue-950/30 dark:text-blue-100"
                      : jobStatus === "COMPLETED"
                        ? "bg-emerald-50 text-emerald-950 dark:bg-emerald-950/30 dark:text-emerald-100"
                        : "bg-card"
                }`}
              >
                <p className="break-words text-sm font-medium text-muted-foreground [overflow-wrap:anywhere]">
                  {employeeJobStatusLabel(jobStatus, t)}
                </p>
                <p className="mt-2 text-3xl font-semibold leading-none tabular-nums">
                  {(statusCounts[jobStatus] ?? 0).toLocaleString(
                    language === "ta" ? "ta-IN" : "en-IN",
                  )}
                </p>
              </div>
            ),
          )}
        </section>

        <section
          aria-label={t("Search this page")}
          className="grid min-w-0 gap-3 rounded-2xl border bg-card p-3 sm:p-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:items-end"
        >
          <label className="min-w-0 space-y-1.5">
            <span className="text-sm font-medium">
              {t("Search this page")}
            </span>
            <span className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input
                id="my-jobs-search"
                type="search"
                aria-label={t("Search this page")}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t("Job ID, title, target, or location")}
                className="h-12 w-full min-w-0 rounded-lg border border-input bg-background pl-9 pr-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              />
            </span>
          </label>
          <div className="flex min-w-0 flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div
              role="group"
              aria-label={t("Status")}
              className="flex min-w-0 flex-wrap gap-2"
            >
              {quickStatusFilters.map((filter) => (
                <Button
                  key={filter.value}
                  type="button"
                  variant={status === filter.value ? "default" : "outline"}
                  aria-pressed={status === filter.value}
                  className="min-h-12 whitespace-nowrap rounded-full px-4"
                  onClick={() => updateStatus(filter.value)}
                >
                  {t(filter.label)}
                </Button>
              ))}
            </div>
            <div className="min-w-0 space-y-1.5 lg:w-48 lg:shrink-0">
              <label
                htmlFor="my-jobs-status"
                className="block text-sm font-medium"
              >
                {t("Status")}
              </label>
              <Select
                value={status}
                onValueChange={(value) =>
                  updateStatus((value as JobStatus | null) ?? ALL_STATUSES)
                }
              >
                <SelectTrigger
                  id="my-jobs-status"
                  aria-label={t("Status")}
                  className="h-auto min-h-12 w-full min-w-0 whitespace-normal rounded-lg text-left text-sm leading-5"
                >
                  <SelectValue className="min-w-0 whitespace-normal break-words">
                    {status === ALL_STATUSES
                      ? t("All statuses")
                      : formatLabel(status, t)}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem
                    value={ALL_STATUSES}
                    className="min-h-11 whitespace-normal"
                  >
                    {t("All statuses")}
                  </SelectItem>
                  {jobStatuses.map((jobStatus) => (
                    <SelectItem
                      key={jobStatus}
                      value={jobStatus}
                      className="min-h-11 whitespace-normal"
                    >
                      {formatLabel(jobStatus, t)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </section>

        {status !== ALL_STATUSES && (
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg bg-primary/5 px-3 py-2">
            <p className="min-w-0 break-words text-sm leading-5 [overflow-wrap:anywhere]">
              {t("Status")}: {employeeJobStatusLabel(status, t)}
            </p>
            <Button
              type="button"
              variant="ghost"
              className={`min-h-11 whitespace-normal px-2 ${employeeLanguageClasses(language, "", "h-auto py-2 leading-5")}`}
              onClick={clearStatusFilter}
            >
              {t("Clear status filter")}
            </Button>
          </div>
        )}

        {jobs.length === 0 ? (
          <div className="rounded-xl bg-card p-6 text-center sm:p-8">
            <p className="font-medium">
              {status === ALL_STATUSES
                ? t("No jobs assigned yet.")
                : t("No jobs found for this status.")}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {t("Assigned jobs will appear here.")}
            </p>
          </div>
        ) : visibleJobs.length === 0 ? (
          <div className="rounded-lg border border-dashed bg-card p-6 text-center sm:p-8">
            <p className="font-medium">
              {t("No jobs on this page match your search.")}
            </p>
            <Button
              type="button"
              variant="link"
              className="mt-2 min-h-11"
              onClick={() => setSearch("")}
            >
              {t("Clear search")}
            </Button>
          </div>
        ) : (
          <div className="grid min-w-0 gap-4 xl:grid-cols-2">
            {visibleJobs.map((job) => {
              const target = getEmployeeJobTargetDetails(job);
              const assignedAt = job.assignedAt
                ? new Date(job.assignedAt)
                : null;
              const assignedAtLabel =
                assignedAt && !Number.isNaN(assignedAt.getTime())
                  ? assignedAt.toLocaleDateString(
                      language === "ta" ? "ta-IN" : "en-IN",
                      { year: "numeric", month: "short", day: "numeric" },
                    )
                  : null;
              const targetPrimary =
                target.type === "BRANCH"
                  ? target.name || target.identity
                  : target.identity;
              return (
                <Card
                  key={job._id}
                  className="flex h-full min-w-0 flex-col overflow-hidden rounded-[22px] border-border bg-card shadow-[0_5px_24px_rgba(15,23,42,.05)] transition-[border-color,transform] hover:-translate-y-0.5 hover:border-primary/40 focus-within:border-primary/50 motion-reduce:transform-none motion-reduce:transition-none"
                >
                  <CardHeader className="space-y-2 p-4 pb-3 sm:p-5 sm:pb-4">
                    <div className="flex min-w-0 items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-xs font-semibold tracking-wide text-primary [overflow-wrap:anywhere]">
                          {t("Job ID")}: {job.jobId}
                        </p>
                        {job.jobNumber && job.jobNumber !== job.jobId && (
                          <p className="mt-1 break-words text-xs text-muted-foreground [overflow-wrap:anywhere]">
                            {t("Job number")}: {job.jobNumber}
                          </p>
                        )}
                      </div>
                      <Badge
                        variant="outline"
                        className={`max-w-[52%] shrink-0 whitespace-normal text-center leading-4 [overflow-wrap:anywhere] ${getEmployeeJobStatusClassName(job.status)}`}
                      >
                        {formatLabel(job.status, t)}
                      </Badge>
                    </div>
                    <CardTitle className="min-w-0 break-words text-xl font-semibold leading-7 tracking-tight [overflow-wrap:anywhere]">
                      {job.title}
                    </CardTitle>
                    <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm text-muted-foreground">
                      <span className="max-w-full break-words font-medium leading-5 text-foreground [overflow-wrap:anywhere]">
                        {employeeDisplayLabel(
                          formatJobWorkType(job.workType),
                          t,
                        )}
                      </span>
                      {job.workType === "ac" && job.acSubType && (
                        <span className="max-w-full break-words [overflow-wrap:anywhere]">
                          {employeeDisplayLabel(
                            formatAcSubType(job.acSubType),
                            t,
                          )}
                        </span>
                      )}
                      <Badge
                        variant={getPriorityVariant(job.priority)}
                        className="max-w-full whitespace-normal text-center leading-5 [overflow-wrap:anywhere]"
                      >
                        {formatLabel(job.priority, t)}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="flex flex-1 flex-col gap-4 p-4 pt-0 sm:p-5 sm:pt-0">
                    <div className="min-w-0 space-y-1 border-y border-border py-3">
                      <p className="min-w-0 break-words text-sm font-semibold leading-5 [overflow-wrap:anywhere]">
                        {t(target.type === "BRANCH" ? "Branch" : "ATM")}:{" "}
                        {targetPrimary || t("Not available")}
                      </p>
                      {target.type === "BRANCH" &&
                        target.name &&
                        target.identity && (
                          <p className="mt-1 break-words text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]">
                            {t("Branch code")}: {target.identity}
                          </p>
                        )}
                      {target.type === "ATM" && target.name && (
                        <p className="mt-1 break-words text-sm leading-5 text-foreground [overflow-wrap:anywhere]">
                          {target.name}
                        </p>
                      )}
                      {(target.address || target.city || target.bankName) && (
                        <div className="min-w-0 space-y-1 text-muted-foreground">
                          {target.address && (
                            <p className="break-words text-sm leading-5 [overflow-wrap:anywhere]">
                              {target.address}
                            </p>
                          )}
                          {target.city && (
                            <p className="break-words text-sm leading-5 [overflow-wrap:anywhere]">
                              {target.city}
                            </p>
                          )}
                          {target.bankName && (
                            <p className="break-words text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]">
                              {t("Bank")}: {target.bankName}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    {assignedAtLabel && (
                      <p className="text-xs text-muted-foreground">
                        {t("Assigned at")}: {assignedAtLabel}
                      </p>
                    )}
                    {job.description && (
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-muted-foreground">
                          {t("Description")}
                        </p>
                        <p className="mt-1 line-clamp-3 break-words text-sm leading-5 text-foreground [overflow-wrap:anywhere]">
                          {job.description}
                        </p>
                      </div>
                    )}

                    {job.rejectionReason && (
                      <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-800 dark:text-amber-200">
                        {job.rejectionReason}
                      </div>
                    )}

                    <div className="mt-auto pt-1">
                      <Button
                        type="button"
                        variant="default"
                        aria-label={t("View details for {job}", {
                          job: job.jobNumber || job.jobId,
                        })}
                        className={`min-h-12 w-full whitespace-normal ${employeeLanguageClasses(language, "", "h-auto py-2 leading-5")}`}
                        onClick={() => navigate(`/employee/jobs/${job._id}`)}
                      >
                        {t("View details")}
                        <ChevronRight aria-hidden="true" className="size-4" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}

      {pagination && pagination.totalPages > 1 && (
        <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="min-w-0 break-words text-sm text-muted-foreground">
            {t("Page {page} of {pages}", {
              page: pagination.page,
              pages: pagination.totalPages,
            })}
          </p>
          <div className="flex w-full gap-2 sm:w-auto">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-auto min-h-11 min-w-0 flex-1 whitespace-normal px-2 py-2 leading-5 sm:flex-none"
              onClick={() =>
                setPaginationState({
                  status: requestedStatus,
                  page: page - 1,
                })
              }
              disabled={page <= 1 || isFetching}
            >
              <ChevronLeft />
              {t("Previous")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-auto min-h-11 min-w-0 flex-1 whitespace-normal px-2 py-2 leading-5 sm:flex-none"
              onClick={() =>
                setPaginationState({
                  status: requestedStatus,
                  page: page + 1,
                })
              }
              disabled={page >= pagination.totalPages || isFetching}
            >
              {t("Next")}
              <ChevronRight />
            </Button>
          </div>
        </div>
      )}
      </div>
    </main>
  );
}
