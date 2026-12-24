import { useEffect, useMemo, useRef, useState } from "react";

type View = "jobs" | "details" | "workflow" | "success";
type Step = "gps" | "before" | "work" | "after" | "review";
type JobState = "pending" | "accepted" | "in-progress" | "paused" | "completed";
type UploadState = "empty" | "uploading" | "success" | "error";

type Material = { id: number; name: string; quantity: string; unit: string };
type Worker = { id: number; type: string; name: string; quantity: string };

const jobs = [
  {
    id: "JOB-2025-1842",
    atmId: "ATM-CH-00427",
    name: "HDFC Bank ATM",
    address: "42, Anna Salai, Teynampet, Chennai 600018",
    shortAddress: "Anna Salai, Teynampet",
    type: "Preventive Maintenance",
    priority: "High",
    assigned: "Today, 8:30 AM",
    state: "pending" as JobState,
  },
  {
    id: "JOB-2025-1839",
    atmId: "ATM-CH-00311",
    name: "ICICI Bank ATM",
    address: "78, Usman Road, T. Nagar, Chennai 600017",
    shortAddress: "Usman Road, T. Nagar",
    type: "Cash dispenser issue",
    priority: "Medium",
    assigned: "Today, 7:45 AM",
    state: "in-progress" as JobState,
  },
  {
    id: "JOB-2025-1828",
    atmId: "ATM-CH-00196",
    name: "Axis Bank ATM",
    address: "11, LB Road, Adyar, Chennai 600020",
    shortAddress: "LB Road, Adyar",
    type: "Card reader repair",
    priority: "Normal",
    assigned: "Yesterday, 2:20 PM",
    state: "accepted" as JobState,
  },
];

const steps: { id: Step; label: string; short: string }[] = [
  { id: "gps", label: "Location", short: "GPS" },
  { id: "before", label: "Before Photos", short: "Before" },
  { id: "work", label: "Maintenance", short: "Work" },
  { id: "after", label: "After Photos", short: "After" },
  { id: "review", label: "Complete", short: "Done" },
];

const ta: Record<string, string> = {
  "My Jobs": "எனது வேலைகள்",
  "Job details": "வேலை விவரங்கள்",
  "Start Job": "வேலையை தொடங்கவும்",
  "Accept Job": "வேலை ஏற்கவும்",
  "Continue Job": "வேலையை தொடரவும்",
  "Verify Location": "இடத்தை சரிபார்க்கவும்",
  "Before Maintenance Photos": "வேலைக்கு முன் புகைப்படங்கள்",
  "Continue Work": "வேலையை தொடரவும்",
  "Pass the Work": "வேலையை தற்காலிகமாக நிறுத்தவும்",
  "Resume Work": "மீண்டும் தொடரவும்",
  "Materials Used": "பயன்படுத்திய பொருட்கள்",
  "Add Material": "பொருட்களை சேர்க்கவும்",
  "Additional Workers": "கூடுதல் பணியாளர்கள்",
  "Add Worker": "பணியாளர்களை சேர்க்கவும்",
  "After Maintenance Photos": "வேலை முடிந்த பின் புகைப்படங்கள்",
  "Confirm Complete Job": "வேலையை முடிக்கவும்",
  "Back to My Jobs": "எனது வேலைகளுக்குத் திரும்பவும்",
};

function Icon({
  name,
  className = "h-5 w-5",
  strokeWidth = 1.8,
}: {
  name: string;
  className?: string;
  strokeWidth?: number;
}) {
  const paths: Record<string, React.ReactNode> = {
    arrowLeft: (
      <>
        <path d="m15 18-6-6 6-6" />
        <path d="M9 12h10" />
      </>
    ),
    briefcase: (
      <>
        <rect width="18" height="14" x="3" y="6" rx="2" />
        <path d="M8 6V4h8v2M3 11h18M10 11v2h4v-2" />
      </>
    ),
    search: (
      <>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-4-4" />
      </>
    ),
    mapPin: (
      <>
        <path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" />
        <circle cx="12" cy="10" r="2.5" />
      </>
    ),
    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>
    ),
    check: <path d="m5 12 4 4L19 6" />,
    chevron: <path d="m9 18 6-6-6-6" />,
    camera: (
      <>
        <path d="M14.5 5 13 3h-2L9.5 5H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2Z" />
        <circle cx="12" cy="12.5" r="3.5" />
      </>
    ),
    upload: (
      <>
        <path d="M12 16V4m0 0L7 9m5-5 5 5" />
        <path d="M5 15v4h14v-4" />
      </>
    ),
    warning: (
      <>
        <path d="M10.3 3.6 2.7 17a2 2 0 0 0 1.7 3h15.2a2 2 0 0 0 1.7-3L13.7 3.6a2 2 0 0 0-3.4 0Z" />
        <path d="M12 9v4m0 3v.1" />
      </>
    ),
    navigation: (
      <>
        <path d="m4 4 16 7-7 2-2 7Z" />
        <path d="m11 13 3-3" />
      </>
    ),
    pause: (
      <>
        <rect x="6" y="4" width="4" height="16" rx="1" />
        <rect x="14" y="4" width="4" height="16" rx="1" />
      </>
    ),
    play: <path d="m7 4 13 8-13 8Z" />,
    plus: (
      <>
        <path d="M12 5v14M5 12h14" />
      </>
    ),
    package: (
      <>
        <path d="m4 7 8-4 8 4-8 4Z" />
        <path d="m4 7 8 4 8-4v10l-8 4-8-4Z" />
        <path d="M12 11v10" />
      </>
    ),
    users: (
      <>
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" />
      </>
    ),
    edit: (
      <>
        <path d="M4 20h4l11-11-4-4L4 16Z" />
        <path d="m13.5 6.5 4 4" />
      </>
    ),
    trash: (
      <>
        <path d="M4 7h16M9 7V4h6v3m3 0-1 14H7L6 7M10 11v6m4-6v6" />
      </>
    ),
    clipboard: (
      <>
        <rect x="5" y="4" width="14" height="17" rx="2" />
        <path d="M9 4V2h6v2M9 10h6m-6 4h6" />
      </>
    ),
    shield: (
      <>
        <path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" />
        <path d="m9 12 2 2 4-4" />
      </>
    ),
    close: (
      <>
        <path d="m6 6 12 12M18 6 6 18" />
      </>
    ),
    wifi: (
      <>
        <path d="M5 13a10 10 0 0 1 14 0M8.5 16.5a5 5 0 0 1 7 0" />
        <circle cx="12" cy="20" r=".5" fill="currentColor" />
      </>
    ),
    info: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v6m0-10v.1" />
      </>
    ),
    logout: (
      <>
        <path d="M10 17l5-5-5-5m5 5H3" />
        <path d="M14 4h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5" />
      </>
    ),
  };
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

function BilingualAction({
  label,
  onClick,
  disabled,
  variant = "primary",
  icon,
  type = "button",
}: {
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  variant?: "primary" | "secondary" | "danger";
  icon?: string;
  type?: "button" | "submit";
}) {
  const styles = {
    primary: "bg-[#1261D8] text-white shadow-[0_5px_16px_rgba(18,97,216,.22)] hover:bg-[#0d52bc]",
    secondary: "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50",
    danger: "border border-orange-200 bg-orange-50 text-orange-800 hover:bg-orange-100",
  };
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`min-h-14 w-full rounded-2xl px-5 py-2.5 font-semibold transition active:scale-[.99] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none ${styles[variant]}`}
    >
      <span className="flex items-center justify-center gap-2">
        {icon && <Icon name={icon} className="h-5 w-5 shrink-0" />}
        <span className="min-w-0">
          <span className="block text-[15px] leading-5">{label}</span>
          {ta[label] && (
            <span
              className={`block text-[11px] font-medium leading-4 ${variant === "primary" ? "text-blue-100" : "text-slate-500"}`}
            >
              {ta[label]}
            </span>
          )}
        </span>
      </span>
    </button>
  );
}

function StatusBadge({ state }: { state: JobState }) {
  const styles: Record<JobState, string> = {
    pending: "bg-orange-50 text-orange-700 ring-orange-200",
    accepted: "bg-blue-50 text-blue-700 ring-blue-200",
    "in-progress": "bg-indigo-50 text-indigo-700 ring-indigo-200",
    paused: "bg-amber-50 text-amber-800 ring-amber-200",
    completed: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  };
  const labels: Record<JobState, string> = {
    pending: "Pending",
    accepted: "Accepted",
    "in-progress": "In Progress",
    paused: "Work Paused",
    completed: "Completed",
  };
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ring-inset ${styles[state]}`}
    >
      {labels[state]}
    </span>
  );
}

function AppHeader({
  title,
  subtitle,
  onBack,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
}) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-[68px] max-w-6xl items-center gap-3 px-4 sm:px-6">
        {onBack ? (
          <button
            onClick={onBack}
            className="-ml-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100"
            aria-label="Go back"
          >
            <Icon name="arrowLeft" />
          </button>
        ) : (
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1261D8] text-white shadow-sm">
            <Icon name="briefcase" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[18px] font-bold tracking-tight text-slate-950">{title}</h1>
          {subtitle && <p className="truncate text-xs text-slate-500">{subtitle}</p>}
        </div>
        <button
          className="flex h-10 min-w-10 items-center justify-center rounded-xl border border-slate-200 px-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50"
          aria-label="Change language"
        >
          தமிழ்
        </button>
        <div className="hidden h-9 w-9 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white sm:flex">
          AR
        </div>
      </div>
    </header>
  );
}

function StatCard({
  value,
  label,
  tone,
}: {
  value: string;
  label: string;
  tone: "orange" | "blue" | "green";
}) {
  const tones = {
    orange: "bg-orange-50 text-orange-700",
    blue: "bg-blue-50 text-blue-700",
    green: "bg-emerald-50 text-emerald-700",
  };
  return (
    <div className={`rounded-2xl p-3.5 ${tones[tone]}`}>
      <p className="text-2xl font-extrabold tracking-tight">{value}</p>
      <p className="mt-0.5 text-[11px] font-semibold leading-4 opacity-80">{label}</p>
    </div>
  );
}

function JobList({ onOpen }: { onOpen: (state: JobState) => void }) {
  const [filter, setFilter] = useState("All");
  const [search, setSearch] = useState("");
  const filtered = jobs.filter((job) => {
    const matchesSearch = `${job.id} ${job.atmId} ${job.name} ${job.shortAddress}`
      .toLowerCase()
      .includes(search.toLowerCase());
    const matchesFilter =
      filter === "All" ||
      (filter === "Pending" && job.state === "pending") ||
      (filter === "In Progress" && job.state === "in-progress");
    return matchesSearch && matchesFilter;
  });
  return (
    <>
      <AppHeader title="My Jobs" subtitle="எனது வேலைகள்" />
      <main className="mx-auto max-w-6xl px-4 py-5 sm:px-6 sm:py-7">
        <div className="mb-6 flex items-end justify-between">
          <div>
            <p className="text-sm font-semibold text-[#1261D8]">Tuesday, 18 March</p>
            <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
              Good morning, Arun
            </h2>
          </div>
          <p className="hidden text-sm text-slate-500 sm:block">3 jobs assigned today</p>
        </div>

        <section className="grid grid-cols-3 gap-2.5 sm:max-w-xl sm:gap-3" aria-label="Job totals">
          <StatCard value="2" label="Pending Jobs" tone="orange" />
          <StatCard value="1" label="In Progress" tone="blue" />
          <StatCard value="12" label="Completed" tone="green" />
        </section>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <label className="relative block flex-1">
            <Icon name="search" className="absolute left-4 top-3.5 h-5 w-5 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-12 w-full rounded-2xl border border-slate-200 bg-white pl-12 pr-4 text-sm outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
              placeholder="Search by Job ID, ATM or location"
            />
          </label>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {["All", "Pending", "In Progress"].map((item) => (
              <button
                key={item}
                onClick={() => setFilter(item)}
                className={`h-12 shrink-0 rounded-2xl px-4 text-sm font-bold transition ${filter === item ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-600"}`}
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        <section className="mt-5 grid gap-4 lg:grid-cols-2">
          {filtered.map((job) => (
            <article
              key={job.id}
              className="rounded-[22px] border border-slate-200 bg-white p-4 shadow-[0_5px_24px_rgba(15,23,42,.05)] sm:p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold tracking-wide text-[#1261D8]">{job.id}</p>
                  <h3 className="mt-1 text-lg font-extrabold text-slate-950">{job.name}</h3>
                  <p className="mt-0.5 text-xs font-medium text-slate-500">{job.atmId}</p>
                </div>
                <StatusBadge state={job.state} />
              </div>
              <div className="mt-4 space-y-2.5 border-y border-slate-100 py-3.5 text-sm">
                <div className="flex items-start gap-2.5 text-slate-600">
                  <Icon name="mapPin" className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                  <span>{job.shortAddress}</span>
                </div>
                <div className="flex items-start gap-2.5 text-slate-600">
                  <Icon name="clipboard" className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                  <span>{job.type}</span>
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between text-xs">
                <div>
                  <span className="text-slate-400">Assigned </span>
                  <span className="font-semibold text-slate-700">{job.assigned}</span>
                </div>
                <span
                  className={`font-bold ${job.priority === "High" ? "text-orange-700" : "text-slate-600"}`}
                >
                  {job.priority} priority
                </span>
              </div>
              <button
                onClick={() => onOpen(job.state)}
                className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#1261D8] px-4 text-sm font-bold text-white shadow-[0_5px_16px_rgba(18,97,216,.18)] transition hover:bg-[#0d52bc]"
              >
                {job.state === "pending"
                  ? "Accept Job"
                  : job.state === "accepted"
                    ? "Start Job"
                    : "Continue Job"}
                <Icon name="chevron" className="h-4 w-4" />
              </button>
            </article>
          ))}
          {filtered.length === 0 && (
            <div className="col-span-full rounded-[22px] border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                <Icon name="search" />
              </div>
              <h3 className="mt-4 font-bold text-slate-900">No jobs found</h3>
              <p className="mt-1 text-sm text-slate-500">Try another Job ID, ATM or filter.</p>
            </div>
          )}
        </section>
      </main>
    </>
  );
}

function InfoRow({ label, value, icon }: { label: string; value: string; icon?: string }) {
  return (
    <div className="flex gap-3 py-3.5">
      {icon && (
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
          <Icon name={icon} className="h-4.5 w-4.5" />
        </div>
      )}
      <div className="min-w-0">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
        <p className="mt-0.5 text-sm font-semibold leading-5 text-slate-800">{value}</p>
      </div>
    </div>
  );
}

function AcceptedDetails({ onBack, onStart }: { onBack: () => void; onStart: () => void }) {
  return (
    <div className="min-h-dvh bg-slate-50">
      <AppHeader title="Job details" subtitle="வேலை விவரங்கள்" onBack={onBack} />
      <main className="mx-auto max-w-3xl px-4 pb-28 pt-5 sm:px-6 sm:pt-7">
        <div className="rounded-[24px] bg-gradient-to-br from-[#0b2146] to-[#153e77] p-5 text-white shadow-lg shadow-blue-950/10 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-blue-200">JOB-2025-1842</p>
              <h2 className="mt-2 text-2xl font-extrabold">HDFC Bank ATM</h2>
              <p className="mt-1 text-sm text-blue-100">ATM-CH-00427</p>
            </div>
            <StatusBadge state="accepted" />
          </div>
          <div className="mt-5 flex items-start gap-2 border-t border-white/15 pt-4 text-sm text-blue-50">
            <Icon name="mapPin" className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              42, Anna Salai, Teynampet,
              <br />
              Chennai 600018
            </span>
          </div>
        </div>
        <section className="mt-4 rounded-[22px] border border-slate-200 bg-white px-4 shadow-sm sm:px-5">
          <div className="grid divide-y divide-slate-100 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
            <div className="sm:pr-6">
              <InfoRow label="Job type" value="Preventive Maintenance" icon="clipboard" />
            </div>
            <div className="sm:pl-6">
              <InfoRow label="Priority" value="High priority" icon="warning" />
            </div>
          </div>
          <div className="border-t border-slate-100">
            <InfoRow label="Assigned" value="18 March 2025, 8:30 AM" icon="clock" />
          </div>
        </section>
        <section className="mt-4 rounded-[22px] border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="text-base font-extrabold text-slate-950">Requested work</h3>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Complete scheduled preventive maintenance. Inspect card reader, cash dispenser, receipt
            printer and clean the ATM cabin.
          </p>
        </section>
        <section className="mt-4 rounded-[22px] border border-blue-100 bg-blue-50 p-5">
          <div className="flex gap-3">
            <Icon name="info" className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />
            <div>
              <h3 className="text-sm font-extrabold text-blue-950">Customer instruction</h3>
              <p className="mt-1 text-sm leading-5 text-blue-800">
                Ask the branch security officer before opening the ATM fascia.
              </p>
            </div>
          </div>
        </section>
      </main>
      <BottomBar>
        <BilingualAction label="Start Job" onClick={onStart} icon="play" />
      </BottomBar>
    </div>
  );
}

function BottomBar({ children }: { children: React.ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/96 px-4 py-3 backdrop-blur sm:px-6">
      <div className="mx-auto max-w-3xl">{children}</div>
    </div>
  );
}

function Progress({ current }: { current: Step }) {
  const currentIndex = steps.findIndex((s) => s.id === current);
  return (
    <div className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-3xl items-start justify-between px-3 py-3 sm:px-6">
        {steps.map((item, index) => {
          const done = index < currentIndex;
          const active = index === currentIndex;
          return (
            <div key={item.id} className="relative flex flex-1 flex-col items-center">
              {index > 0 && (
                <div
                  className={`absolute right-1/2 top-3.5 h-0.5 w-full ${index <= currentIndex ? "bg-emerald-500" : "bg-slate-200"}`}
                />
              )}
              <div
                className={`relative z-10 flex h-7 w-7 items-center justify-center rounded-full border-2 text-[10px] font-extrabold ${done ? "border-emerald-500 bg-emerald-500 text-white" : active ? "border-[#1261D8] bg-[#1261D8] text-white shadow-[0_0_0_4px_#dbeafe]" : "border-slate-200 bg-white text-slate-400"}`}
              >
                {done ? <Icon name="check" className="h-3.5 w-3.5" strokeWidth={2.5} /> : index + 1}
              </div>
              <span
                className={`mt-1.5 hidden text-[10px] font-bold leading-3 min-[380px]:block ${active ? "text-blue-700" : done ? "text-emerald-700" : "text-slate-400"}`}
              >
                {item.short}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function WorkflowHeader({ state, onBack }: { state: JobState; onBack: () => void }) {
  return (
    <div className="sticky top-0 z-30">
      <AppHeader title="HDFC Bank ATM" subtitle="JOB-2025-1842 · ATM-CH-00427" onBack={onBack} />
      <div className="absolute right-16 top-5 hidden sm:block">
        <StatusBadge state={state} />
      </div>
    </div>
  );
}

function SectionHeading({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <div>
      <p className="text-xs font-extrabold uppercase tracking-[.14em] text-[#1261D8]">{eyebrow}</p>
      <h2 className="mt-1.5 text-2xl font-extrabold tracking-tight text-slate-950">{title}</h2>
      <p className="mt-2 text-sm leading-5 text-slate-500">{description}</p>
    </div>
  );
}

function GPSScreen({ onVerified }: { onVerified: () => void }) {
  const [status, setStatus] = useState<"ready" | "checking" | "verified" | "error">("ready");
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    [],
  );
  const verify = () => {
    setStatus("checking");
    timer.current = window.setTimeout(() => {
      setStatus("verified");
      timer.current = window.setTimeout(onVerified, 900);
    }, 1400);
  };
  return (
    <>
      <main className="mx-auto max-w-3xl px-4 pb-28 pt-6 sm:px-6">
        <SectionHeading
          eyebrow="Step 1 of 5"
          title="Verify your location"
          description="You must be within 20 metres of the ATM to continue."
        />
        <div className="relative mt-5 overflow-hidden rounded-[24px] border border-slate-200 bg-[#e9f1ec] shadow-sm">
          <div className="map-grid h-48 sm:h-56">
            <div className="absolute left-[20%] top-[28%] h-3 w-40 rotate-12 rounded-full bg-white/90" />
            <div className="absolute right-[5%] top-[44%] h-3 w-52 -rotate-[38deg] rounded-full bg-white/90" />
            <div className="absolute left-[45%] top-[12%] h-52 w-3 rotate-[8deg] rounded-full bg-white/90" />
            <div className="absolute left-1/2 top-1/2 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-blue-500/15 ring-1 ring-blue-500/20">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#1261D8] text-white shadow-lg ring-4 ring-white">
                <Icon name="navigation" className="h-4 w-4" />
              </div>
            </div>
            <div className="absolute right-[22%] top-[22%] flex h-9 w-9 items-center justify-center rounded-full bg-slate-900 text-white shadow-md">
              <Icon name="mapPin" className="h-4 w-4" />
            </div>
            <span className="absolute bottom-3 left-3 rounded-lg bg-white/90 px-2 py-1 text-[10px] font-bold text-slate-500 shadow-sm">
              Anna Salai
            </span>
          </div>
        </div>

        <section
          className={`mt-4 rounded-[22px] border p-4 transition ${status === "verified" ? "border-emerald-200 bg-emerald-50" : status === "error" ? "border-red-200 bg-red-50" : "border-slate-200 bg-white"}`}
        >
          <div className="flex items-start gap-3">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${status === "verified" ? "bg-emerald-600 text-white" : status === "error" ? "bg-red-100 text-red-700" : "bg-blue-50 text-blue-700"}`}
            >
              {status === "checking" ? (
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-blue-200 border-t-blue-700" />
              ) : (
                <Icon
                  name={
                    status === "verified" ? "check" : status === "error" ? "warning" : "navigation"
                  }
                />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h3
                className={`font-extrabold ${status === "verified" ? "text-emerald-900" : status === "error" ? "text-red-900" : "text-slate-900"}`}
              >
                {status === "ready" && "Location permission ready"}
                {status === "checking" && "Checking your location..."}
                {status === "verified" && "Location verified successfully"}
                {status === "error" && "You are too far from the ATM"}
              </h3>
              <p className="mt-1 text-xs leading-5 text-slate-600">
                {status === "ready" && "Tap the button below to check your current location."}
                {status === "checking" && "Please stay still for an accurate GPS reading."}
                {status === "verified" && "You are 12 m from the ATM. Moving to photos..."}
                {status === "error" &&
                  "Move closer to the ATM and try again. Required distance: 20 m."}
              </p>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-current/10 pt-3 text-xs">
            <div>
              <span className="block text-slate-400">ATM location</span>
              <span className="mt-0.5 block font-bold text-slate-700">Anna Salai</span>
            </div>
            <div>
              <span className="block text-slate-400">GPS accuracy</span>
              <span className="mt-0.5 block font-bold text-slate-700">
                {status === "verified" ? "± 6 metres" : "Waiting..."}
              </span>
            </div>
          </div>
        </section>
        <button
          onClick={() => setStatus("error")}
          className="mx-auto mt-4 block text-xs font-semibold text-slate-400 underline underline-offset-4"
        >
          Preview distance error
        </button>
      </main>
      <BottomBar>
        <BilingualAction
          label={status === "error" ? "Try Again" : "Verify Location"}
          onClick={verify}
          disabled={status === "checking" || status === "verified"}
          icon="navigation"
        />
      </BottomBar>
    </>
  );
}

function PhotoSlot({
  index,
  state,
  onUpload,
  after,
}: {
  index: number;
  state: UploadState;
  onUpload: () => void;
  after?: boolean;
}) {
  return (
    <button
      onClick={onUpload}
      disabled={state === "uploading"}
      className={`group relative flex min-h-[118px] w-full items-center gap-4 overflow-hidden rounded-[20px] border-2 p-4 text-left transition disabled:cursor-wait sm:min-h-[145px] sm:flex-col sm:justify-center sm:text-center ${state === "success" ? "border-emerald-300 bg-emerald-50" : state === "error" ? "border-red-300 bg-red-50" : "border-dashed border-slate-300 bg-white hover:border-blue-400 hover:bg-blue-50/30"}`}
    >
      {state === "success" && (
        <div
          className={`absolute inset-y-0 left-0 w-28 bg-gradient-to-br ${after ? "from-indigo-100 to-sky-200" : "from-slate-200 to-blue-100"} sm:inset-x-0 sm:top-0 sm:h-16 sm:w-auto`}
        >
          <div className="photo-pattern h-full w-full opacity-50" />
        </div>
      )}
      <div
        className={`relative z-10 flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${state === "success" ? "ml-[92px] bg-emerald-600 text-white sm:ml-0 sm:mt-8" : state === "error" ? "bg-red-100 text-red-700" : "bg-blue-50 text-blue-700"}`}
      >
        {state === "uploading" ? (
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-blue-200 border-t-blue-700" />
        ) : (
          <Icon name={state === "success" ? "check" : state === "error" ? "warning" : "camera"} />
        )}
      </div>
      <div className="relative z-10 min-w-0 flex-1 sm:flex-none">
        <p
          className={`text-sm font-extrabold ${state === "success" ? "text-emerald-900" : state === "error" ? "text-red-900" : "text-slate-800"}`}
        >
          {after ? "After " : ""}Photo {index}
        </p>
        <p className="mt-1 text-xs leading-4 text-slate-500">
          {state === "empty" && "Tap to open camera"}
          {state === "uploading" && "Uploading... 65%"}
          {state === "success" && "Uploaded · Tap to retake"}
          {state === "error" && "Upload failed · Tap to retry"}
        </p>
      </div>
      {state === "uploading" && (
        <div className="absolute inset-x-0 bottom-0 h-1 bg-blue-100">
          <div className="h-full w-2/3 animate-pulse bg-[#1261D8]" />
        </div>
      )}
    </button>
  );
}

function PhotosScreen({
  after,
  states,
  onUpload,
  onContinue,
  onPass,
}: {
  after?: boolean;
  states: UploadState[];
  onUpload: (i: number) => void;
  onContinue: () => void;
  onPass?: () => void;
}) {
  const count = states.filter((state) => state === "success").length;
  const complete = count === 3;
  return (
    <>
      <main className="mx-auto max-w-3xl px-4 pb-40 pt-6 sm:px-6">
        <SectionHeading
          eyebrow={`Step ${after ? "4" : "2"} of 5`}
          title={after ? "After Maintenance Photos" : "Before Maintenance Photos"}
          description={`Take 3 clear photos ${after ? "after completing" : "before starting"} the work.`}
        />
        <div className="mt-5 flex items-center justify-between rounded-2xl bg-slate-900 px-4 py-3 text-white">
          <div className="flex items-center gap-2.5">
            <Icon name="camera" className="h-5 w-5 text-blue-300" />
            <span className="text-sm font-bold">{count} / 3 Photos Uploaded</span>
          </div>
          <span className="text-xs font-semibold text-slate-300">
            {complete ? "Complete" : `${3 - count} remaining`}
          </span>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {states.map((state, index) => (
            <PhotoSlot
              key={index}
              index={index + 1}
              state={state}
              onUpload={() => onUpload(index)}
              after={after}
            />
          ))}
        </div>
        <div className="mt-4 flex gap-2 rounded-2xl border border-blue-100 bg-blue-50 p-3.5 text-xs leading-5 text-blue-800">
          <Icon name="info" className="h-5 w-5 shrink-0" />
          <p>
            Keep the full ATM visible. Photos upload automatically when you have a network
            connection.
          </p>
        </div>
        {!complete && (
          <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-sm font-bold text-slate-800">Why is Continue disabled?</p>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              All 3 required photos must upload successfully before you can continue.
            </p>
          </div>
        )}
      </main>
      <BottomBar>
        <div className="space-y-2">
          <BilingualAction
            label={after ? "Review & Complete" : "Continue Work"}
            onClick={onContinue}
            disabled={!complete}
            icon={complete ? "check" : "camera"}
          />
          {!after && complete && onPass && (
            <BilingualAction
              label="Pass the Work"
              onClick={onPass}
              variant="secondary"
              icon="pause"
            />
          )}
        </div>
      </BottomBar>
    </>
  );
}

function CompletionRow({ label, detail }: { label: string; detail: string }) {
  return (
    <div className="flex items-center gap-3 py-3">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
        <Icon name="check" className="h-4 w-4" strokeWidth={2.5} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold text-slate-800">{label}</p>
        <p className="text-xs text-slate-500">{detail}</p>
      </div>
    </div>
  );
}

function WorkScreen({
  materials,
  workers,
  onMaterial,
  onWorker,
  onRemoveMaterial,
  onRemoveWorker,
  onPass,
  onAfter,
}: {
  materials: Material[];
  workers: Worker[];
  onMaterial: () => void;
  onWorker: () => void;
  onRemoveMaterial: (id: number) => void;
  onRemoveWorker: (id: number) => void;
  onPass: () => void;
  onAfter: () => void;
}) {
  const [notes, setNotes] = useState("");
  return (
    <>
      <main className="mx-auto max-w-3xl px-4 pb-44 pt-6 sm:px-6">
        <div className="flex items-start justify-between gap-3">
          <SectionHeading
            eyebrow="Step 3 of 5"
            title="Maintenance in progress"
            description="Complete the requested work and record anything used."
          />
          <StatusBadge state="in-progress" />
        </div>
        <section className="mt-5 rounded-[22px] border border-emerald-200 bg-emerald-50 px-4">
          <CompletionRow label="Location verified" detail="12 m from ATM · GPS accuracy ±6 m" />
          <div className="border-t border-emerald-200">
            <CompletionRow
              label="Before photos completed"
              detail="3 photos uploaded successfully"
            />
          </div>
        </section>
        <section className="mt-4 rounded-[22px] border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="flex items-center gap-2 font-extrabold text-slate-950">
            <Icon name="clipboard" className="h-5 w-5 text-blue-600" /> Work instructions
          </h3>
          <ol className="mt-4 space-y-3 text-sm text-slate-600">
            {[
              "Inspect card reader and clean sensor",
              "Test cash dispenser mechanism",
              "Check receipt printer and paper roll",
              "Clean ATM screen and surrounding cabin",
            ].map((text, index) => (
              <li key={text} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-bold text-slate-600">
                  {index + 1}
                </span>
                <span className="pt-0.5 leading-5">{text}</span>
              </li>
            ))}
          </ol>
        </section>
        <section className="mt-4 rounded-[22px] border border-slate-200 bg-white p-4 sm:p-5">
          <label className="text-sm font-extrabold text-slate-900" htmlFor="notes">
            Work notes <span className="font-medium text-slate-400">(optional)</span>
          </label>
          <textarea
            id="notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            className="mt-3 w-full resize-none rounded-2xl border border-slate-200 bg-slate-50 p-3 text-sm outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
            placeholder="Add a short note about the work..."
          />
        </section>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <OptionalCard
            type="material"
            items={materials}
            onAdd={onMaterial}
            onRemove={onRemoveMaterial}
          />
          <OptionalCard type="worker" items={workers} onAdd={onWorker} onRemove={onRemoveWorker} />
        </div>
      </main>
      <BottomBar>
        <div className="grid gap-2 sm:grid-cols-[1fr_2fr]">
          <BilingualAction
            label="Pass the Work"
            onClick={onPass}
            variant="secondary"
            icon="pause"
          />
          <BilingualAction label="Take After Photos" onClick={onAfter} icon="camera" />
        </div>
      </BottomBar>
    </>
  );
}

function OptionalCard({
  type,
  items,
  onAdd,
  onRemove,
}: {
  type: "material" | "worker";
  items: Material[] | Worker[];
  onAdd: () => void;
  onRemove: (id: number) => void;
}) {
  const material = type === "material";
  return (
    <section className="rounded-[22px] border border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
            <Icon name={material ? "package" : "users"} className="h-4.5 w-4.5" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              {material ? "Materials Used" : "Additional Workers"}
            </h3>
            <p className="text-[11px] text-slate-400">Optional</p>
          </div>
        </div>
        <button
          onClick={onAdd}
          className="flex h-10 items-center gap-1.5 rounded-xl bg-blue-50 px-3 text-xs font-bold text-blue-700 hover:bg-blue-100"
        >
          <Icon name="plus" className="h-4 w-4" /> Add
        </button>
      </div>
      {items.length === 0 ? (
        <p className="mt-4 rounded-xl bg-slate-50 p-3 text-xs text-slate-500">
          None added. Add only if used for this job.
        </p>
      ) : (
        <div className="mt-3 space-y-2">
          {items.map((item) => (
            <div key={item.id} className="flex items-center gap-2 rounded-xl bg-slate-50 p-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-slate-800">
                  {material ? (item as Material).name : (item as Worker).name}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Qty: {item.quantity}
                  {material ? ` ${(item as Material).unit}` : ` · ${(item as Worker).type}`}
                </p>
              </div>
              <button
                onClick={onAdd}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-white"
                aria-label="Edit"
              >
                <Icon name="edit" className="h-4 w-4" />
              </button>
              <button
                onClick={() => onRemove(item.id)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-red-500 hover:bg-red-50"
                aria-label="Remove"
              >
                <Icon name="trash" className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function PausedScreen({ onResume }: { onResume: () => void }) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-[24px] bg-orange-100 text-orange-700">
        <Icon name="pause" className="h-8 w-8" />
      </div>
      <div className="mt-5 text-center">
        <StatusBadge state="paused" />
        <h2 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-950">
          Work is safely paused
        </h2>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">
          Your GPS verification, 3 before photos and job information are saved. Resume this same job
          when you are ready.
        </p>
      </div>
      <section className="mt-6 rounded-[22px] border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <p className="text-xs font-bold text-blue-700">JOB-2025-1842</p>
            <h3 className="mt-1 font-extrabold text-slate-900">HDFC Bank ATM</h3>
          </div>
          <span className="text-xs font-semibold text-slate-500">ATM-CH-00427</span>
        </div>
        <div className="grid grid-cols-2 gap-4 pt-4 text-sm">
          <div>
            <p className="text-xs text-slate-400">Paused at</p>
            <p className="mt-1 font-bold text-slate-700">10:42 AM</p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Progress saved</p>
            <p className="mt-1 font-bold text-emerald-700">2 of 5 steps</p>
          </div>
        </div>
      </section>
      <div className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
        <div className="flex gap-3">
          <Icon name="shield" className="h-5 w-5 shrink-0" />
          <p>
            <strong>Your photos are safe.</strong>
            <br />
            <span className="text-xs">You will not need to upload them again.</span>
          </p>
        </div>
      </div>
      <div className="mt-6">
        <BilingualAction label="Resume Work" onClick={onResume} icon="play" />
      </div>
    </main>
  );
}

function Sheet({
  type,
  onClose,
  onSave,
}: {
  type: "material" | "worker";
  onClose: () => void;
  onSave: (values: any) => void;
}) {
  const material = type === "material";
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [unit, setUnit] = useState(material ? "Piece" : "Technician");
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-6"
      onMouseDown={(e) => {
        if (e.currentTarget === e.target) onClose();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onSave(material ? { name, quantity, unit } : { name, quantity, type: unit });
        }}
        className="w-full max-w-lg rounded-t-[28px] bg-white p-5 shadow-2xl sm:rounded-[28px] sm:p-6"
      >
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-blue-600">
              Optional entry
            </p>
            <h2 className="mt-1 text-xl font-extrabold text-slate-950">
              {material ? "Add Material" : "Add Worker"}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {material ? "பொருட்களை சேர்க்கவும்" : "பணியாளர்களை சேர்க்கவும்"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-600"
          >
            <Icon name="close" className="h-5 w-5" />
          </button>
        </div>
        <div className="mt-5 space-y-4">
          <label className="block">
            <span className="text-sm font-bold text-slate-700">
              {material ? "Material name" : "Worker name"}
            </span>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-2 h-12 w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
              placeholder={material ? "e.g. Receipt paper roll" : "e.g. S. Kumar"}
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label>
              <span className="text-sm font-bold text-slate-700">Quantity</span>
              <input
                type="number"
                min="1"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="mt-2 h-12 w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
              />
            </label>
            <label>
              <span className="text-sm font-bold text-slate-700">
                {material ? "Unit" : "Worker type"}
              </span>
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="mt-2 h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
              >
                {(material
                  ? ["Piece", "Roll", "Box", "Metre"]
                  : ["Technician", "Helper", "Electrician", "Security"]
                ).map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="block">
            <span className="text-sm font-bold text-slate-700">
              Notes <span className="font-normal text-slate-400">(optional)</span>
            </span>
            <textarea
              className="mt-2 w-full resize-none rounded-xl border border-slate-200 p-3 text-sm outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
              rows={2}
              placeholder="Add a short note..."
            />
          </label>
        </div>
        <div className="mt-6">
          <BilingualAction
            type="submit"
            label={material ? "Add Material" : "Add Worker"}
            disabled={!name.trim()}
            icon="plus"
          />
        </div>
      </form>
    </div>
  );
}

function ReviewScreen({
  materials,
  workers,
  onConfirm,
}: {
  materials: Material[];
  workers: Worker[];
  onConfirm: () => void;
}) {
  const [status, setStatus] = useState<"ready" | "checking" | "error">("ready");
  const confirm = () => {
    if (status === "checking") return;
    setStatus("checking");
    window.setTimeout(onConfirm, 1600);
  };
  return (
    <>
      <main className="mx-auto max-w-3xl px-4 pb-32 pt-6 sm:px-6">
        <SectionHeading
          eyebrow="Final step"
          title="Ready to Complete Job?"
          description="Review the required items below before submitting."
        />
        <section className="mt-5 rounded-[22px] border border-slate-200 bg-white px-4 shadow-sm sm:px-5">
          <CompletionRow label="GPS verification" detail="Verified at job start" />
          <div className="border-t border-slate-100">
            <CompletionRow label="Before photos" detail="3 / 3 uploaded" />
          </div>
          <div className="border-t border-slate-100">
            <CompletionRow label="After photos" detail="3 / 3 uploaded" />
          </div>
          <div className="border-t border-slate-100">
            <CompletionRow
              label="Materials recorded"
              detail={materials.length ? `${materials.length} item added` : "No materials used"}
            />
          </div>
          <div className="border-t border-slate-100">
            <CompletionRow
              label="Additional workers"
              detail={workers.length ? `${workers.length} worker added` : "No additional workers"}
            />
          </div>
        </section>
        <section className="mt-4 rounded-[22px] bg-[#0b2146] p-5 text-white">
          <p className="text-xs font-bold text-blue-200">JOB-2025-1842</p>
          <h3 className="mt-1 text-lg font-extrabold">HDFC Bank ATM</h3>
          <p className="mt-2 text-xs leading-5 text-blue-100">
            Preventive maintenance completed. Card reader, cash dispenser and receipt printer
            inspected.
          </p>
        </section>
        <div
          className={`mt-4 flex gap-3 rounded-2xl border p-4 ${status === "checking" ? "border-blue-200 bg-blue-50" : status === "error" ? "border-red-200 bg-red-50" : "border-orange-200 bg-orange-50"}`}
        >
          {status === "checking" ? (
            <span className="mt-0.5 h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-blue-200 border-t-blue-700" />
          ) : (
            <Icon name="navigation" className="h-5 w-5 shrink-0 text-orange-700" />
          )}
          <div>
            <p className="text-sm font-extrabold text-slate-900">
              {status === "checking" ? "Verifying location..." : "Location checked on submit"}
            </p>
            <p className="mt-1 text-xs leading-5 text-slate-600">
              {status === "checking"
                ? "Please wait. Do not close this page."
                : "Your current GPS location will be refreshed automatically when you confirm."}
            </p>
          </div>
        </div>
      </main>
      <BottomBar>
        <BilingualAction
          label="Confirm Complete Job"
          onClick={confirm}
          disabled={status === "checking"}
          icon="check"
        />
      </BottomBar>
    </>
  );
}

function SuccessScreen({
  materials,
  workers,
  onDone,
}: {
  materials: Material[];
  workers: Worker[];
  onDone: () => void;
}) {
  return (
    <div className="min-h-dvh bg-gradient-to-b from-emerald-50 to-slate-50">
      <main className="mx-auto max-w-xl px-4 py-10 text-center sm:px-6 sm:py-16">
        <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-emerald-600 text-white shadow-[0_14px_36px_rgba(5,150,105,.25)] ring-8 ring-emerald-100">
          <Icon name="check" className="h-12 w-12" strokeWidth={2.4} />
        </div>
        <p className="mt-7 text-xs font-extrabold uppercase tracking-[.18em] text-emerald-700">
          Completed
        </p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-950">
          Job Completed
          <br />
          Successfully
        </h1>
        <p className="mt-2 text-sm font-medium text-slate-500">வேலை வெற்றிகரமாக முடிந்தது</p>
        <section className="mt-7 rounded-[24px] border border-slate-200 bg-white p-5 text-left shadow-[0_10px_35px_rgba(15,23,42,.07)]">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <p className="text-xs font-bold text-blue-700">JOB-2025-1842</p>
              <h2 className="mt-1 text-lg font-extrabold text-slate-900">HDFC Bank ATM</h2>
              <p className="mt-0.5 text-xs text-slate-500">ATM-CH-00427</p>
            </div>
            <StatusBadge state="completed" />
          </div>
          <div className="grid grid-cols-2 gap-3 py-4 text-xs">
            <div>
              <p className="text-slate-400">Completed at</p>
              <p className="mt-1 font-bold text-slate-700">18 Mar, 11:24 AM</p>
            </div>
            <div>
              <p className="text-slate-400">Total photos</p>
              <p className="mt-1 font-bold text-slate-700">6 uploaded</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 text-xs">
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-slate-400">Materials</p>
              <p className="mt-1 font-bold text-slate-700">{materials.length || "None"}</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-slate-400">Extra workers</p>
              <p className="mt-1 font-bold text-slate-700">{workers.length || "None"}</p>
            </div>
          </div>
        </section>
        <div className="mt-6">
          <BilingualAction label="Back to My Jobs" onClick={onDone} icon="briefcase" />
        </div>
      </main>
    </div>
  );
}

export default function App() {
  const [view, setView] = useState<View>("jobs");
  const [step, setStep] = useState<Step>("gps");
  const [jobState, setJobState] = useState<JobState>("pending");
  const [paused, setPaused] = useState(false);
  const [beforePhotos, setBeforePhotos] = useState<UploadState[]>(["empty", "empty", "empty"]);
  const [afterPhotos, setAfterPhotos] = useState<UploadState[]>(["empty", "empty", "empty"]);
  const [sheet, setSheet] = useState<"material" | "worker" | null>(null);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);

  const uploadPhoto = (after: boolean, index: number) => {
    const setter = after ? setAfterPhotos : setBeforePhotos;
    setter((current) => current.map((value, i) => (i === index ? "uploading" : value)));
    window.setTimeout(
      () => setter((current) => current.map((value, i) => (i === index ? "success" : value))),
      900,
    );
  };

  const content = useMemo(() => {
    if (view === "jobs")
      return (
        <JobList
          onOpen={(state) => {
            setJobState(state === "pending" ? "accepted" : state);
            if (state === "pending" || state === "accepted") setView("details");
            else {
              setView("workflow");
              setStep("work");
            }
          }}
        />
      );
    if (view === "details")
      return (
        <AcceptedDetails
          onBack={() => setView("jobs")}
          onStart={() => {
            setJobState("in-progress");
            setStep("gps");
            setView("workflow");
          }}
        />
      );
    if (view === "success")
      return (
        <SuccessScreen
          materials={materials}
          workers={workers}
          onDone={() => {
            setView("jobs");
            setJobState("completed");
          }}
        />
      );
    return (
      <div className="min-h-dvh bg-slate-50">
        <WorkflowHeader state={paused ? "paused" : jobState} onBack={() => setView("jobs")} />
        {!paused && <Progress current={step} />}
        {paused ? (
          <PausedScreen
            onResume={() => {
              setPaused(false);
              setJobState("in-progress");
              setStep("work");
            }}
          />
        ) : step === "gps" ? (
          <GPSScreen onVerified={() => setStep("before")} />
        ) : step === "before" ? (
          <PhotosScreen
            states={beforePhotos}
            onUpload={(i) => uploadPhoto(false, i)}
            onContinue={() => setStep("work")}
            onPass={() => {
              setPaused(true);
              setJobState("paused");
            }}
          />
        ) : step === "work" ? (
          <WorkScreen
            materials={materials}
            workers={workers}
            onMaterial={() => setSheet("material")}
            onWorker={() => setSheet("worker")}
            onRemoveMaterial={(id) =>
              setMaterials((items) => items.filter((item) => item.id !== id))
            }
            onRemoveWorker={(id) => setWorkers((items) => items.filter((item) => item.id !== id))}
            onPass={() => {
              setPaused(true);
              setJobState("paused");
            }}
            onAfter={() => setStep("after")}
          />
        ) : step === "after" ? (
          <PhotosScreen
            after
            states={afterPhotos}
            onUpload={(i) => uploadPhoto(true, i)}
            onContinue={() => setStep("review")}
          />
        ) : (
          <ReviewScreen
            materials={materials}
            workers={workers}
            onConfirm={() => {
              setJobState("completed");
              setView("success");
            }}
          />
        )}
        {sheet && (
          <Sheet
            type={sheet}
            onClose={() => setSheet(null)}
            onSave={(values) => {
              if (sheet === "material")
                setMaterials((items) => [...items, { ...values, id: Date.now() }]);
              else setWorkers((items) => [...items, { ...values, id: Date.now() }]);
              setSheet(null);
            }}
          />
        )}
      </div>
    );
  }, [view, step, jobState, paused, beforePhotos, afterPhotos, sheet, materials, workers]);

  return <div className="min-h-dvh bg-slate-50 text-slate-900 antialiased">{content}</div>;
}
