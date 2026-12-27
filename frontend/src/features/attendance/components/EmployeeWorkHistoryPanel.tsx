import { useState } from "react";
import { isAxiosError } from "axios";
import { useNavigate } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getATMDisplayId } from "@/features/atms/atmDisplay.utils";
import { useEmployeeWorkHistory } from "@/features/employees/hooks/useEmployeeWorkHistory";
import type {
  EmployeeJobActivity,
  EmployeeRecurringActivity,
  EmployeeWorkHistoryCategory,
} from "@/services/employee.service";

const PAGE_LIMIT = 20;

function isJobActivity(
  activity: EmployeeJobActivity | EmployeeRecurringActivity,
): activity is EmployeeJobActivity {
  return "targetType" in activity;
}

function formatStatus(status: string) {
  if (status === "ON_HOLD") return "Paused";
  if (status === "NOT_RECORDED") return "Status not recorded";
  return status
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function formatTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function formatBusinessDate(value: string | null) {
  if (!value) return "—";
  const date = new Date(`${value.slice(0, 10)}T06:30:00.000Z`);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
  }).format(date);
}

function formatBusinessDateTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function getErrorMessage(error: unknown) {
  if (isAxiosError<{ message?: string }>(error)) {
    return error.response?.data?.message || "Please try again.";
  }
  return error instanceof Error ? error.message : "Please try again.";
}

function WorkHistoryTable({
  employeeId,
  date,
  category,
}: {
  employeeId: string;
  date: string;
  category: EmployeeWorkHistoryCategory;
}) {
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const query = useEmployeeWorkHistory(
    employeeId,
    date,
    category,
    page,
    PAGE_LIMIT,
  );
  const activities = query.data?.items ?? [];
  const jobs = activities.filter(isJobActivity);
  const recurring = activities.filter(
    (activity): activity is EmployeeRecurringActivity =>
      !isJobActivity(activity),
  );

  if (query.isLoading) {
    return (
      <p className="py-6 text-sm text-muted-foreground" role="status">
        Loading {category === "jobs" ? "job" : "recurring maintenance"} activity...
      </p>
    );
  }

  if (query.isError) {
    return (
      <div
        className="flex flex-wrap items-center justify-between gap-3 py-4"
        role="alert"
      >
        <p className="text-sm text-destructive">
          Work history could not be loaded. {getErrorMessage(query.error)}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
        >
          {query.isFetching ? "Retrying..." : "Retry"}
        </Button>
      </div>
    );
  }

  if (activities.length === 0) {
    return (
      <p className="py-6 text-sm text-muted-foreground">
        No {category === "jobs" ? "ordinary job" : "recurring maintenance"}{" "}
        activity was recorded for this employee on {date}.
      </p>
    );
  }

  return (
    <>
      {category === "jobs" ? (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[920px] text-sm">
            <caption className="sr-only">
              Ordinary jobs for employee on {date}
            </caption>
            <thead className="border-b bg-muted/50">
              <tr className="text-left">
                <th scope="col" className="px-3 py-3 font-medium">Job ID</th>
                <th scope="col" className="px-3 py-3 font-medium">Target</th>
                <th scope="col" className="px-3 py-3 font-medium">Location</th>
                <th scope="col" className="px-3 py-3 font-medium">Nature of work</th>
                <th scope="col" className="px-3 py-3 font-medium">Recorded status</th>
                <th scope="col" className="px-3 py-3 font-medium">Started</th>
                <th scope="col" className="px-3 py-3 font-medium">Completed</th>
                <th scope="col" className="px-3 py-3 font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {jobs.map((job) => (
                <tr key={job._id}>
                  <td className="px-3 py-3 font-medium">{job.jobId}</td>
                  <td className="px-3 py-3">
                    <div>{job.targetType}</div>
                    <div className="text-xs text-muted-foreground">
                      {job.targetType === "ATM"
                        ? getATMDisplayId({
                            atmId: job.targetId,
                            clientAtmId: job.clientAtmId,
                          }) || "ATM unavailable"
                        : job.targetId || "Branch unavailable"}
                    </div>
                  </td>
                  <td className="px-3 py-3">{job.locationName || "—"}</td>
                  <td className="px-3 py-3">{job.natureOfWork || job.title}</td>
                  <td className="px-3 py-3">
                    <Badge variant="outline">{formatStatus(job.status)}</Badge>
                  </td>
                  <td className="px-3 py-3">{formatTime(job.startedAt)}</td>
                  <td className="px-3 py-3">{formatTime(job.completedAt)}</td>
                  <td className="px-3 py-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => navigate(`/admin/jobs/${job._id}`)}
                    >
                      View job
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[1020px] text-sm">
            <caption className="sr-only">
              Recurring maintenance activity for employee on {date}
            </caption>
            <thead className="border-b bg-muted/50">
              <tr className="text-left">
                <th scope="col" className="px-3 py-3 font-medium">ATM ID</th>
                <th scope="col" className="px-3 py-3 font-medium">ATM location</th>
                <th scope="col" className="px-3 py-3 font-medium">Maintenance type</th>
                <th scope="col" className="px-3 py-3 font-medium">Scheduled date</th>
                <th scope="col" className="px-3 py-3 font-medium">Actual cleaning date</th>
                <th scope="col" className="px-3 py-3 font-medium">Recorded at</th>
                <th scope="col" className="px-3 py-3 font-medium">Recorded status</th>
                <th scope="col" className="px-3 py-3 font-medium">Cleaner</th>
                <th scope="col" className="px-3 py-3 font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {recurring.map((activity) => (
                <tr key={activity.occurrenceKey}>
                  <td className="px-3 py-3 font-medium">
                    {getATMDisplayId({
                      atmId: activity.atmId,
                      clientAtmId: activity.clientAtmId,
                    }) || "ATM unavailable"}
                  </td>
                  <td className="px-3 py-3">{activity.locationName || "—"}</td>
                  <td className="px-3 py-3">
                    {activity.maintenanceType === "DAILY_CLEANING"
                      ? "Daily Cleaning"
                      : "Weekly Mopping"}
                  </td>
                  <td className="px-3 py-3">
                    {formatBusinessDate(activity.scheduledDate)}
                  </td>
                  <td className="px-3 py-3">
                    {formatBusinessDate(activity.actualCleaningDate)}
                  </td>
                  <td className="px-3 py-3">
                    {formatBusinessDateTime(activity.recordedAt)}
                  </td>
                  <td className="px-3 py-3">
                    <Badge variant="outline">{formatStatus(activity.status)}</Badge>
                  </td>
                  <td className="px-3 py-3">
                    {activity.cleanerType === "OUTSOURCED"
                      ? `Outsourced${activity.outsourcedCleanerName ? ` · ${activity.outsourcedCleanerName}` : ""}`
                      : activity.cleanerType === "INTERNAL"
                        ? "Internal"
                        : "—"}
                  </td>
                  <td className="px-3 py-3">
                    {activity.detailPath ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => navigate(activity.detailPath!)}
                      >
                        View details
                      </Button>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {query.data && query.data.pagination.totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3">
          <p className="text-sm text-muted-foreground">
            {query.data.pagination.total} record(s) · Page {page} of{" "}
            {query.data.pagination.totalPages}
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={page <= 1 || query.isFetching}
              onClick={() => setPage((current) => Math.max(current - 1, 1))}
            >
              Previous
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={
                page >= query.data.pagination.totalPages || query.isFetching
              }
              onClick={() => setPage((current) => current + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

export default function EmployeeWorkHistoryPanel({
  employeeId,
  date,
}: {
  employeeId: string;
  date: string;
}) {
  const [category, setCategory] =
    useState<EmployeeWorkHistoryCategory>("jobs");

  return (
    <section
      className="mt-4 border-t pt-4"
      aria-label={`Work history for ${date}`}
    >
      <div
        className="mb-4 inline-flex flex-wrap gap-2"
        role="group"
        aria-label="Work history category"
      >
        <Button
          type="button"
          variant={category === "jobs" ? "default" : "outline"}
          aria-pressed={category === "jobs"}
          onClick={() => setCategory("jobs")}
        >
          Jobs
        </Button>
        <Button
          type="button"
          variant={category === "recurringMaintenance" ? "default" : "outline"}
          aria-pressed={category === "recurringMaintenance"}
          onClick={() => setCategory("recurringMaintenance")}
        >
          Recurring Maintenance
        </Button>
      </div>
      <WorkHistoryTable
        key={`${employeeId}:${date}:${category}`}
        employeeId={employeeId}
        date={date}
        category={category}
      />
    </section>
  );
}
