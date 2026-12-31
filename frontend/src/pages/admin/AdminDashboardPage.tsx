import {
  AlertCircle,
  AlertTriangle,
  BriefcaseBusiness,
  Monitor,
  Users,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { motion, useReducedMotion } from "motion/react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DashboardLoadingSkeleton,
  SkeletonBlock,
} from "@/features/dashboard/components/DashboardSkeleton";
import EmployeePerformance from "@/features/dashboard/components/EmployeePerformance";
import JobTrendsChart from "@/features/dashboard/components/JobTrendsChart";
import OperationsSummary from "@/features/dashboard/components/OperationsSummary";
import { useDashboardStats } from "@/features/dashboard/hooks/useDashboardStats";
import { useRecentActivity } from "@/features/dashboard/hooks/useRecentActivity";
import { getAdminComplaints } from "@/features/complaints/services/complaint.service";
import type { ComplaintStatus } from "@/features/complaints/types/complaint.types";

const UNRESOLVED_COMPLAINT_STATUSES: ComplaintStatus[] = [
  "OPEN",
  "ASSIGNED",
  "IN_PROGRESS",
];

function useCriticalUnresolvedComplaints() {
  return useQuery({
    queryKey: ["dashboard-attention", "critical-unresolved-complaints"],
    queryFn: async () => {
      const results = await Promise.all(
        UNRESOLVED_COMPLAINT_STATUSES.map((status) =>
          getAdminComplaints({
            status,
            priority: "CRITICAL",
            page: 1,
            limit: 1,
          }),
        ),
      );
      return results.reduce(
        (total, result) => total + result.pagination.total,
        0,
      );
    },
    staleTime: 1000 * 60,
  });
}

const metricContainerVariants = {
  hidden: {},
  visible: {
    transition: { staggerChildren: 0.07 },
  },
};

const metricVariants = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.28, ease: "easeOut" as const },
  },
};

const sectionVariants = {
  hidden: { opacity: 0, y: 8 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.3, ease: "easeOut" as const },
  },
};

const metricStyles = {
  neutral: {
    icon: "bg-muted text-muted-foreground",
    value: "text-foreground",
  },
  attention: {
    icon: "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
    value: "text-amber-800 dark:text-amber-200",
  },
};

function DashboardMetric({
  title,
  value,
  description,
  icon: Icon,
  color,
}: {
  title: string;
  value: number;
  description: string;
  icon: typeof BriefcaseBusiness;
  color: keyof typeof metricStyles;
}) {
  const styles = metricStyles[color];
  return (
    <motion.div
      variants={metricVariants}
      className="min-w-0 rounded-xl border bg-card p-4 shadow-sm sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-medium text-muted-foreground">{title}</p>
        <span className={`shrink-0 rounded-lg p-2 ${styles.icon}`}>
          <Icon aria-hidden="true" className="size-5" />
        </span>
      </div>
      <p
        className={`mt-4 text-3xl font-semibold tracking-tight tabular-nums ${styles.value}`}
      >
        {value.toLocaleString()}
      </p>
      <p className="mt-1 break-words text-sm text-muted-foreground">
        {description}
      </p>
    </motion.div>
  );
}

function StatusRing({ section, rows }: {
  section: "jobs" | "complaints";
  rows: [string, number, string][];
}) {
  const total = rows.reduce((sum, [, count]) => sum + count, 0);
  let offset = 0;
  const items = rows.map(([label, count, color]) => {
    const start = offset;
    offset += total ? count / total * 100 : 0;
    return { label, count, color, start, length: offset - start,
      to: `/admin/${section}?status=${label.toUpperCase().replaceAll(" ", "_")}` };
  });
  return (
    <CardContent className="flex flex-wrap items-center justify-center gap-5 p-5">
      <div className="relative grid size-36 shrink-0 place-items-center">
        <svg className="absolute inset-0 size-full -rotate-90" viewBox="0 0 100 100" aria-label={section}>
          <circle cx="50" cy="50" r="41" strokeWidth="12" fill="none" className="stroke-muted" />
          {items.map(({label, count, color, start, length, to}) => count > 0 && (
            <Link key={label} to={to} aria-label={`${label}: ${count}`} className="hover:opacity-75">
              <circle cx="50" cy="50" r="41" pathLength="100" fill="none" stroke={color}
                strokeWidth="12" strokeDasharray={`${length} 100`} strokeDashoffset={-start}>
                <title>{label} · {count}</title>
              </circle>
            </Link>
          ))}
        </svg>
        <div className="pointer-events-none text-center text-xs capitalize text-muted-foreground">
          <strong className="block text-2xl text-foreground">{total}</strong>{section}
        </div>
      </div>
      <div className="min-w-0 flex-[1_1_13rem]">
        {items.map(({label, count, color, to}) => (
          <Link key={label} to={to} className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-muted">
            <span className="size-2 rounded-full" style={{backgroundColor: color}} />{label}
            <strong className="ml-auto tabular-nums">{count}</strong>
          </Link>
        ))}
      </div>
    </CardContent>
  );
}

function RecentActivitySkeleton() {
  return (
    <div
      className="space-y-4"
      role="status"
      aria-label="Loading recent activity"
    >
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-2">
            <SkeletonBlock className="h-4 w-2/3" />
            <SkeletonBlock className="h-3 w-1/2" />
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <SkeletonBlock className="h-5 w-20" />
            <SkeletonBlock className="h-5 w-14" />
          </div>
        </div>
      ))}
    </div>
  );
}

function AttentionRequired({
  reducedMotion,
}: {
  reducedMotion: boolean | null;
}) {
  const {
    data: criticalUnresolvedCount,
    isLoading,
    isError,
    refetch,
    isFetching,
  } = useCriticalUnresolvedComplaints();

  return (
    <motion.section
      aria-labelledby="attention-required-title"
      variants={sectionVariants}
      initial={reducedMotion ? false : "hidden"}
      animate="visible"
      className="min-w-0"
    >
      <Card className="min-w-0 border-t-2 border-t-amber-500 shadow-sm">
        <CardHeader className="p-4 sm:p-5">
          <CardTitle
            id="attention-required-title"
            className="flex items-center gap-2 text-base"
          >
            <AlertCircle
              aria-hidden="true"
              className="size-5 text-amber-600 dark:text-amber-400"
            />
            Attention Required
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            Items needing operational follow-up.
          </p>
        </CardHeader>
        <CardContent className="p-4 pt-0 sm:p-5 sm:pt-0">
          {isLoading && criticalUnresolvedCount === undefined ? (
            <div
              className="space-y-3"
              role="status"
              aria-label="Loading attention items"
            >
              <SkeletonBlock className="h-16 w-full" />
            </div>
          ) : isError && criticalUnresolvedCount === undefined ? (
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4"
              role="alert"
            >
              <p className="text-sm text-destructive">
                Could not load attention items.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void refetch()}
                disabled={isFetching}
              >
                {isFetching ? "Retrying..." : "Retry"}
              </Button>
            </div>
          ) : criticalUnresolvedCount === undefined ? (
            <p className="text-sm text-muted-foreground" role="status">
              Critical complaint count is unavailable.
            </p>
          ) : criticalUnresolvedCount === 0 ? (
            <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              No critical unresolved complaints.
            </p>
          ) : (
            <div className="flex min-w-0 flex-col gap-3 rounded-lg border border-amber-300/70 bg-amber-50/60 p-4 dark:border-amber-900 dark:bg-amber-950/30 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <AlertTriangle
                  aria-hidden="true"
                  className="mt-0.5 size-5 shrink-0 text-amber-700 dark:text-amber-300"
                />
                <div className="min-w-0">
                  <p className="font-medium">
                    {criticalUnresolvedCount.toLocaleString()} critical
                    unresolved{" "}
                    {criticalUnresolvedCount === 1 ? "complaint" : "complaints"}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Open, assigned, and in-progress critical complaints.
                  </p>
                </div>
              </div>
              <Link
                to="/admin/complaints?priority=CRITICAL"
                className="shrink-0 text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Review complaints
              </Link>
            </div>
          )}
        </CardContent>
      </Card>
    </motion.section>
  );
}

function activityStatusVariant(status: string) {
  const normalizedStatus = status.toUpperCase();
  if (
    ["COMPLETED", "VERIFIED", "APPROVED", "CLOSED", "RESOLVED"].includes(
      normalizedStatus,
    )
  ) {
    return "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200";
  }
  if (["IN_PROGRESS", "ACCEPTED"].includes(normalizedStatus)) {
    return "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-200";
  }
  if (["PENDING", "ON_HOLD", "REJECTED"].includes(normalizedStatus)) {
    return "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200";
  }
  if (["CANCELLED"].includes(normalizedStatus)) {
    return "border-muted-foreground/30 bg-muted text-muted-foreground";
  }
  if (["ASSIGNED"].includes(normalizedStatus)) {
    return "border-yellow-200 bg-yellow-50 text-yellow-800 dark:border-yellow-900 dark:bg-yellow-950 dark:text-yellow-200";
  }
  if (["OPEN"].includes(normalizedStatus)) {
    return "border-yellow-200 bg-yellow-50 text-yellow-800 dark:border-yellow-900 dark:bg-yellow-950 dark:text-yellow-200";
  }
  return "border-border bg-background text-foreground";
}

export default function AdminDashboardPage() {
  const { data, isLoading } = useDashboardStats();
  const {
    data: activityData,
    isLoading: isActivityLoading,
    isError: isActivityError,
  } = useRecentActivity();
  const reducedMotion = useReducedMotion();

  if (isLoading && !data) {
    return <DashboardLoadingSkeleton />;
  }

  if (!data) {
    return (
      <main className="min-w-0 p-4 sm:p-6 lg:p-8">
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
        >
          Failed to load dashboard data. Please try again.
        </div>
      </main>
    );
  }

  const cards = [
    {
      title: "Total Jobs",
      value: data.jobs.total,
      description: `${data.jobs.pending.toLocaleString()} pending`,
      icon: BriefcaseBusiness,
      color: "neutral",
    },
    {
      title: "Total ATMs",
      value: data.atms.total,
      description: `${data.atms.active.toLocaleString()} active`,
      icon: Monitor,
      color: "neutral",
    },
    {
      title: "Employees",
      value: data.employees.total,
      description: `${data.employees.workingToday.toLocaleString()} on active jobs`,
      icon: Users,
      color: "neutral",
    },
    {
      title: "Open Complaints",
      value: data.complaints.open,
      description: `${data.complaints.criticalOpen.toLocaleString()} critical`,
      icon: AlertTriangle,
      color: "attention",
    },
  ] as const;

  return (
    <motion.main
      initial={reducedMotion ? false : "hidden"}
      animate="visible"
      variants={sectionVariants}
      className="min-w-0 space-y-6 p-4 sm:p-6 lg:p-8"
    >
      <header>
        <p className="text-sm font-medium text-muted-foreground">
          Operations overview
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
          Dashboard
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {new Intl.DateTimeFormat("en-IN", {dateStyle:"full", timeZone:"Asia/Kolkata"}).format(new Date())} · India time
        </p>
      </header>

      <motion.section
        aria-label="Key operational metrics"
        variants={metricContainerVariants}
        initial={reducedMotion ? false : "hidden"}
        animate="visible"
        className="grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-4"
      >
        {cards.map((card, index) => (
          <Link key={card.title} className="min-w-0 rounded-xl transition-shadow hover:shadow-md [&>div]:h-full" to={["/admin/jobs","/admin/atms","/admin/employees","/admin/complaints?status=OPEN"][index]}>
          <DashboardMetric
            title={card.title}
            value={card.value}
            description={card.description}
            icon={card.icon}
            color={card.color}
          />
          </Link>
        ))}
      </motion.section>

      <nav aria-label="Quick actions" className="flex flex-wrap gap-2">
        {([["Create job","/admin/jobs"],["Create complaint","/admin/complaints?create=1"],["Add ATM","/admin/atms"],["Assign ATMs","/admin/atm-assignments"]] as const).map(([label,to])=>(
          <Link key={to} to={to} state={{create:true}} className="rounded-lg border bg-card px-4 py-2 text-sm font-medium hover:bg-muted">{label}</Link>
        ))}
      </nav>
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Job overview">
        <div className="flex items-center justify-between rounded-xl border bg-card p-4"><span className="text-sm">Completed today</span><strong className="text-xl">{data.jobs.completedToday ?? "—"}</strong></div>
        {([["Jobs created today",data.jobs.today,"/admin/jobs?created=today"],["Pending",data.jobs.pending,"/admin/jobs?status=PENDING"],["In progress",data.jobs.inProgress,"/admin/jobs?status=IN_PROGRESS"]] as const).map(([label,count,to])=>(
          <Link className="flex items-center justify-between rounded-xl border bg-card p-4 hover:bg-muted" key={to} to={to}>
            <span className="text-sm">{label}</span><strong className="text-xl">{count}</strong>
          </Link>
        ))}
      </section>
      <AttentionRequired reducedMotion={reducedMotion} />
      <nav aria-label="Field operations" className="grid gap-3 sm:grid-cols-3">
        {([["GPS requests","location-requests"],["Recurring maintenance","recurring-maintenance"],["Audit records","amc"]] as const).map(([label,path]) => (
          <Link key={path} className="flex justify-between rounded-lg border bg-card p-4 text-sm font-medium hover:bg-muted" to={`/admin/${path}`}>{label}<span aria-hidden="true">→</span></Link>
        ))}
      </nav>

      <section
        aria-label="Operational details"
        className="grid min-w-0 items-start gap-4 md:grid-cols-2 lg:grid-cols-4"
      >
        <motion.div
          variants={sectionVariants}
          initial={reducedMotion ? false : "hidden"}
          animate="visible"
          className="min-w-0 lg:col-span-2"
        >
          <Card className="min-w-0 border-t-2 border-t-amber-400 shadow-sm">
            <CardHeader className="p-4 pb-0 sm:p-5 sm:pb-0">
              <CardTitle className="text-base">Job Status</CardTitle>
            </CardHeader>
            <StatusRing section="jobs" rows={[
              ["Pending", data.jobs.pending, "#d97706"],
              ["Assigned", data.jobs.assigned, "#0284c7"],
              ["In Progress", data.jobs.inProgress, "#7c3aed"],
              ["Completed", data.jobs.completed, "#059669"],
              ["Accepted", data.jobs.accepted ?? 0, "#0891b2"],
              ["On hold", data.jobs.onHold ?? 0, "#ca8a04"],
              ["Verified", data.jobs.verified ?? 0, "#0f766e"],
              ["Approved", data.jobs.approved ?? 0, "#16a34a"],
              ["Closed", data.jobs.closed ?? 0, "#475569"],
              ["Rejected", data.jobs.rejected ?? 0, "#e11d48"],
              ["Cancelled", data.jobs.cancelled, "#94a3b8"],
            ]} />
          </Card>
        </motion.div>

        <motion.div
          variants={sectionVariants}
          initial={reducedMotion ? false : "hidden"}
          animate="visible"
          className="min-w-0 lg:col-span-2"
        >
          <Card className="min-w-0 border-t-2 border-t-rose-400 shadow-sm">
            <CardHeader className="p-4 pb-0 sm:p-5 sm:pb-0">
              <CardTitle className="text-base">Complaints</CardTitle>
            </CardHeader>
            <StatusRing section="complaints" rows={[
              ["Open", data.complaints.open, "#e11d48"],
              ["Assigned", data.complaints.assigned, "#0284c7"],
              ["In Progress", data.complaints.inProgress, "#7c3aed"],
              ["Resolved", data.complaints.resolved, "#059669"],
            ]} />
          </Card>
        </motion.div>

        <motion.div
          variants={sectionVariants}
          initial={reducedMotion ? false : "hidden"}
          animate="visible"
          className="min-w-0 md:col-span-2 lg:col-span-4"
        >
          <JobTrendsChart />
        </motion.div>

        <motion.div
          variants={sectionVariants}
          initial={reducedMotion ? false : "hidden"}
          animate="visible"
          className="min-w-0 md:col-span-2 lg:col-span-4"
        >
          <div className="mb-3 flex justify-end">
            <Link to="/admin/employees" className="text-sm font-medium text-primary hover:underline">View all employees →</Link>
          </div>
          <EmployeePerformance />
        </motion.div>

        <motion.div
          variants={sectionVariants}
          initial={reducedMotion ? false : "hidden"}
          animate="visible"
          className="min-w-0 md:col-span-2 lg:col-span-2"
        >
          <OperationsSummary />
        </motion.div>

        <motion.div
          variants={sectionVariants}
          initial={reducedMotion ? false : "hidden"}
          animate="visible"
          className="min-w-0 md:col-span-2 lg:col-span-2"
        >
          <Card className="min-w-0 shadow-sm">
            <CardHeader className="p-4 sm:p-5">
              <CardTitle className="text-base">Recent Activity</CardTitle>
              <p className="text-sm text-muted-foreground">
                Latest jobs and complaints.
              </p>
            </CardHeader>
            <CardContent className="p-4 pt-0 sm:p-5 sm:pt-0">
              {isActivityLoading && !activityData ? (
                <RecentActivitySkeleton />
              ) : isActivityError && !activityData ? (
                <p className="text-sm text-destructive" role="alert">
                  Failed to load recent activity.
                </p>
              ) : !activityData?.activities.length ? (
                <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                  No recent activity.
                </p>
              ) : (
                <div className="divide-y">
                  {activityData.activities.map((activity) => (
                    <div
                      key={`${activity.type}-${activity.id}`}
                      className="flex min-w-0 items-start justify-between gap-3 py-3 sm:gap-4 sm:py-4"
                    >
                      <div className="min-w-0">
                        <p className="break-words text-sm font-medium">
                          {activity.title}
                        </p>
                        <p className="mt-1 whitespace-normal break-words text-xs text-muted-foreground">
                          {activity.atmName}
                          {activity.employeeName
                            ? ` · ${activity.employeeName}`
                            : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <Badge
                          variant="outline"
                          className={activityStatusVariant(activity.status)}
                        >
                          {activity.status.replaceAll("_", " ")}
                        </Badge>
                        <Badge
                          variant="outline"
                          className="border-border bg-muted/60 text-foreground"
                        >
                          {activity.priority}
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </motion.div>
      </section>
    </motion.main>
  );
}
