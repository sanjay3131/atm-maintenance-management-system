import { useMemo, useState } from "react";
import { isAxiosError } from "axios";
import { Link } from "react-router-dom";
import { UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import AdminInvitationDialog from "@/features/admin-management/components/AdminInvitationDialog";
import AdminInvitationsPanel from "@/features/admin-management/components/AdminInvitationsPanel";
import { useAdminAccounts } from "@/features/admin-management/admin-management.hooks";
import type { AdminAccount } from "@/features/admin-management/admin-management.types";
import {
  accountStatusLabel,
  formatAdminManagementDate,
} from "@/features/admin-management/admin-management.utils";
import { useAdminInvitations } from "@/features/admin-management/admin-management.hooks";

const PAGE_SIZE = 10;
const ALL_STATUSES = "all";
const EMPTY_ACCOUNTS: AdminAccount[] = [];

function getErrorMessage(error: unknown) {
  if (isAxiosError<{ message?: string }>(error)) {
    return error.response?.data?.message || "Admin accounts could not be loaded.";
  }
  return error instanceof Error
    ? error.message
    : "Admin accounts could not be loaded.";
}

function AccountStatus({ status }: { status: string }) {
  const classes =
    status === "active"
      ? "bg-emerald-100 text-emerald-950 dark:bg-emerald-950 dark:text-emerald-200"
      : status === "inactive"
        ? "bg-muted text-muted-foreground"
        : status === "blocked"
          ? "bg-rose-100 text-rose-950 dark:bg-rose-950 dark:text-rose-200"
          : "bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-200";

  return (
    <span className={`inline-flex min-h-6 items-center rounded px-2 text-xs font-medium ${classes}`}>
      {accountStatusLabel(status)}
    </span>
  );
}

function VerificationStatus({ verified }: { verified?: boolean }) {
  if (verified === undefined) {
    return <span className="text-sm text-muted-foreground">—</span>;
  }
  return (
    <span className={verified ? "text-sm text-emerald-800 dark:text-emerald-300" : "text-sm text-muted-foreground"}>
      {verified ? "Verified" : "Not verified"}
    </span>
  );
}

function AccountActions({ account }: { account: AdminAccount }) {
  return (
    <Link
      className="inline-flex min-h-10 items-center text-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      to={`/super-admin/admins/${account._id}`}
      aria-label={`View ${account.firstName} ${account.lastName ?? ""} Admin details`}
    >
      View details
    </Link>
  );
}

function AdminAccountsPanel() {
  const accountsQuery = useAdminAccounts();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState(ALL_STATUSES);
  const [page, setPage] = useState(1);
  const accounts = accountsQuery.data ?? EMPTY_ACCOUNTS;

  const filteredAccounts = useMemo(() => {
    const query = search.trim().toLowerCase();
    return accounts.filter((account) => {
      if (statusFilter !== ALL_STATUSES && account.status !== statusFilter) {
        return false;
      }
      if (!query) return true;
      return [
        account.firstName,
        account.lastName,
        account.email,
        account.phoneNumber,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(query);
    });
  }, [accounts, search, statusFilter]);
  const totalPages = Math.max(1, Math.ceil(filteredAccounts.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageAccounts = filteredAccounts.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );
  const firstVisible =
    filteredAccounts.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const lastVisible = Math.min(currentPage * PAGE_SIZE, filteredAccounts.length);

  const updateSearch = (value: string) => {
    setSearch(value);
    setPage(1);
  };
  const updateStatusFilter = (value: string | null) => {
    setStatusFilter(value ?? ALL_STATUSES);
    setPage(1);
  };

  return (
    <section aria-labelledby="administrators-heading" className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id="administrators-heading" className="text-base font-semibold">
            Administrators
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {accountsQuery.data
              ? `${accounts.length} Admin ${accounts.length === 1 ? "account" : "accounts"}`
              : "Admin account directory"}
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-[minmax(240px,1fr)_180px]">
          <label className="space-y-1.5 text-sm font-medium">
            Search administrators
            <input
              type="search"
              value={search}
              onChange={(event) => updateSearch(event.target.value)}
              placeholder="Name, email, or phone"
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm font-normal"
            />
          </label>
          <label className="space-y-1.5 text-sm font-medium">
            Account status
            <Select value={statusFilter} onValueChange={updateStatusFilter}>
              <SelectTrigger aria-label="Filter administrators by account status" className="h-9 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_STATUSES}>All statuses</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="inactive">Inactive</SelectItem>
                <SelectItem value="blocked">Blocked</SelectItem>
                <SelectItem value="pending">Pending</SelectItem>
              </SelectContent>
            </Select>
          </label>
        </div>
      </div>

      {accountsQuery.isLoading ? (
        <Card className="shadow-none">
          <CardContent className="space-y-4 p-5" role="status" aria-label="Loading Admin accounts">
            <div className="h-5 w-40 animate-pulse rounded bg-muted" />
            <div className="h-12 animate-pulse rounded bg-muted/70" />
            <div className="h-12 animate-pulse rounded bg-muted/70" />
            <div className="h-12 animate-pulse rounded bg-muted/70" />
          </CardContent>
        </Card>
      ) : accountsQuery.isError ? (
        <Card className="shadow-none">
          <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-destructive" role="alert">
              {getErrorMessage(accountsQuery.error)}
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => void accountsQuery.refetch()}
            >
              Retry
            </Button>
          </CardContent>
        </Card>
      ) : filteredAccounts.length === 0 ? (
        <Card className="shadow-none">
          <CardContent className="p-6 text-sm text-muted-foreground">
            {accounts.length === 0
              ? "No Admin accounts have completed setup yet."
              : "No administrators match these filters."}
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="hidden overflow-hidden rounded-lg border bg-card xl:block">
            <table className="w-full table-fixed text-left text-sm">
              <thead className="text-xs font-normal text-muted-foreground">
                <tr className="h-10">
                  <th scope="col" className="w-[18%] px-4 font-normal">Administrator</th>
                  <th scope="col" className="w-[22%] px-4 font-normal">Email address</th>
                  <th scope="col" className="w-[15%] px-4 font-normal">Phone</th>
                  <th scope="col" className="w-[12%] px-4 font-normal">Status</th>
                  <th scope="col" className="w-[13%] px-4 font-normal">Email verification</th>
                  <th scope="col" className="w-[13%] px-4 font-normal">Created</th>
                  <th scope="col" className="w-[7%] px-4 font-normal">Details</th>
                </tr>
              </thead>
              <tbody>
                {pageAccounts.map((account) => (
                  <tr key={account._id} className="min-h-12 border-t border-border/70">
                    <th scope="row" className="truncate px-4 py-3 font-medium">
                      {[account.firstName, account.lastName].filter(Boolean).join(" ")}
                    </th>
                    <td className="truncate px-4 py-3">{account.email}</td>
                    <td className="truncate px-4 py-3 text-muted-foreground">{account.phoneNumber || "—"}</td>
                    <td className="px-4 py-3"><AccountStatus status={account.status} /></td>
                    <td className="px-4 py-3"><VerificationStatus verified={account.emailVerified} /></td>
                    <td className="truncate px-4 py-3 text-muted-foreground">{formatAdminManagementDate(account.createdAt)}</td>
                    <td className="px-4 py-3"><AccountActions account={account} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-3 xl:hidden">
            {pageAccounts.map((account) => (
              <Card key={account._id} className="shadow-none">
                <CardContent className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate font-medium">
                        {[account.firstName, account.lastName].filter(Boolean).join(" ")}
                      </h3>
                      <p className="mt-1 truncate text-sm text-muted-foreground">{account.email}</p>
                    </div>
                    <AccountStatus status={account.status} />
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                    <div>
                      <dt className="text-xs text-muted-foreground">Phone</dt>
                      <dd className="mt-0.5 truncate">{account.phoneNumber || "—"}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">Email verification</dt>
                      <dd className="mt-0.5"><VerificationStatus verified={account.emailVerified} /></dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-xs text-muted-foreground">Created</dt>
                      <dd className="mt-0.5">{formatAdminManagementDate(account.createdAt)}</dd>
                    </div>
                  </dl>
                  <AccountActions account={account} />
                </CardContent>
              </Card>
            ))}
          </div>

          <Pagination
            first={firstVisible}
            last={lastVisible}
            total={filteredAccounts.length}
            currentPage={currentPage}
            totalPages={totalPages}
            onPageChange={setPage}
          />
        </>
      )}
    </section>
  );
}

function Pagination({
  first,
  last,
  total,
  currentPage,
  totalPages,
  onPageChange,
}: {
  first: number;
  last: number;
  total: number;
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}) {
  if (totalPages <= 1) return null;

  return (
    <div className="flex flex-col gap-3 text-sm sm:flex-row sm:items-center sm:justify-between">
      <p className="text-muted-foreground">
        {first}–{last} of {total}
      </p>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={currentPage <= 1}
          onClick={() => onPageChange(currentPage - 1)}
        >
          Previous
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={currentPage >= totalPages}
          onClick={() => onPageChange(currentPage + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}

export default function AdminManagementPage() {
  const [activeView, setActiveView] = useState<"admins" | "invitations">("admins");
  const [invitationOpen, setInvitationOpen] = useState(false);
  const accountsQuery = useAdminAccounts();
  const invitationsQuery = useAdminInvitations();
  const accounts = accountsQuery.data ?? [];
  const invitations = invitationsQuery.data ?? [];
  const pendingAdminInvitations = invitations.filter(
    (invitation) => invitation.role === "admin",
  );
  const activeCount = accounts.filter((account) => account.status === "active").length;
  const inactiveCount = accounts.filter((account) => account.status === "inactive").length;

  const summaryValue = (
    value: number,
    isLoading: boolean,
    isError: boolean,
  ) => (isLoading || isError ? "—" : value.toLocaleString());

  return (
    <main className="min-h-full bg-gray-50 p-3 text-foreground dark:bg-background sm:p-5 lg:p-6">
      <div className="mx-auto max-w-[1600px] space-y-6 rounded-xl border border-border bg-background p-4 dark:bg-card sm:p-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Admin Management</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Manage administrator accounts and security.
            </p>
          </div>
          <Button
            type="button"
            className="min-h-10 w-full sm:w-auto"
            onClick={() => setInvitationOpen(true)}
          >
            <UserPlus aria-hidden="true" />
            Add Admin
          </Button>
        </header>

        <Card className="shadow-none">
          <CardContent className="grid grid-cols-2 gap-y-4 p-4 sm:grid-cols-4 sm:divide-x sm:divide-border/70 sm:gap-y-0">
            <SummaryItem
              label="Total Admin accounts"
              value={summaryValue(accounts.length, accountsQuery.isLoading, accountsQuery.isError)}
            />
            <SummaryItem
              label="Active"
              value={summaryValue(activeCount, accountsQuery.isLoading, accountsQuery.isError)}
            />
            <SummaryItem
              label="Inactive"
              value={summaryValue(inactiveCount, accountsQuery.isLoading, accountsQuery.isError)}
            />
            <SummaryItem
              label="Pending invitations"
              value={summaryValue(
                pendingAdminInvitations.length,
                invitationsQuery.isLoading,
                invitationsQuery.isError,
              )}
            />
          </CardContent>
        </Card>

        <div role="tablist" aria-label="Admin management views" className="flex gap-6 border-b border-border">
          <button
            type="button"
            role="tab"
            aria-selected={activeView === "admins"}
            className={`min-h-11 border-b-2 px-1 text-sm font-medium ${
              activeView === "admins"
                ? "border-foreground text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
            onClick={() => setActiveView("admins")}
          >
            Administrators
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeView === "invitations"}
            className={`min-h-11 border-b-2 px-1 text-sm font-medium ${
              activeView === "invitations"
                ? "border-foreground text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
            onClick={() => setActiveView("invitations")}
          >
            Pending invitations
            {pendingAdminInvitations.length > 0 && !invitationsQuery.isError && (
              <span className="ml-2 text-xs text-muted-foreground">
                {pendingAdminInvitations.length}
              </span>
            )}
          </button>
        </div>

        {activeView === "admins" ? (
          <AdminAccountsPanel />
        ) : (
          <AdminInvitationsPanel />
        )}
      </div>

      <AdminInvitationDialog
        open={invitationOpen}
        onOpenChange={setInvitationOpen}
      />
    </main>
  );
}

function SummaryItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="px-2 first:pl-0 sm:px-5">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-medium tabular-nums">{value}</p>
    </div>
  );
}
