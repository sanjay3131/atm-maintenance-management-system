import { useEffect, useState, type ReactNode } from "react";
import { isAxiosError } from "axios";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Pencil,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useBanks } from "@/features/banks/hooks/useBanks";
import { useDistricts } from "@/features/users/hooks/useDistricts";
import { useRegionsByBank } from "@/features/users/hooks/useRegionsByBank";
import BranchLookupFeedback from "@/features/branches/components/BranchLookupFeedback";
import BranchFormDialog from "@/features/branches/components/BranchFormDialog";
import {
  useBranches,
  useDeleteBranch,
  useUpdateBranchStatus,
} from "@/features/branches/hooks/useBranches";
import type { Branch } from "@/features/branches/types/branch.types";

const ALL = "all";
const PAGE_SIZE = 10;

function getErrorMessage(error: unknown) {
  if (isAxiosError<{ message?: string }>(error)) {
    return error.response?.data?.message || "The branch request failed.";
  }
  return error instanceof Error ? error.message : "The branch request failed.";
}

const inputClassName =
  "h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

function BranchStatus({ active }: { active: boolean }) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${
        active
          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
          : "bg-muted text-muted-foreground"
      }`}
    >
      {active ? "Active" : "Inactive"}
    </span>
  );
}

export default function BranchesPage() {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [bankId, setBankId] = useState(ALL);
  const [regionId, setRegionId] = useState(ALL);
  const [districtId, setDistrictId] = useState(ALL);
  const [status, setStatus] = useState(ALL);
  const [page, setPage] = useState(1);
  const [showCreate, setShowCreate] = useState(false);
  const [branchToEdit, setBranchToEdit] = useState<Branch | null>(null);
  const [branchToView, setBranchToView] = useState<Branch | null>(null);
  const [branchToDelete, setBranchToDelete] = useState<Branch | null>(null);
  const [branchToChangeStatus, setBranchToChangeStatus] =
    useState<Branch | null>(null);

  useEffect(() => {
    const timeout = window.setTimeout(
      () => setDebouncedSearch(search.trim()),
      300,
    );
    return () => window.clearTimeout(timeout);
  }, [search]);

  const query = useBranches({
    search: debouncedSearch || undefined,
    bankId: bankId === ALL ? undefined : bankId,
    regionId: regionId === ALL ? undefined : regionId,
    districtId: districtId === ALL ? undefined : districtId,
    isActive:
      status === ALL ? undefined : status === "active",
    page,
    limit: PAGE_SIZE,
  });
  const banksQuery = useBanks();
  const banks = banksQuery.data ?? [];
  const regionsQuery = useRegionsByBank(bankId === ALL ? "" : bankId, true);
  const regions = regionsQuery.data ?? [];
  const districtsQuery = useDistricts(
    true,
    regionId === ALL ? undefined : regionId,
  );
  const districts = districtsQuery.data ?? [];
  const statusMutation = useUpdateBranchStatus();
  const deleteMutation = useDeleteBranch();
  const branches = query.data?.branches ?? [];
  const totalPages = Math.max(query.data?.pagination.totalPages ?? 1, 1);
  const hasFilters =
    Boolean(search.trim()) ||
    bankId !== ALL ||
    regionId !== ALL ||
    districtId !== ALL ||
    status !== ALL;

  const clearFilters = () => {
    setSearch("");
    setDebouncedSearch("");
    setBankId(ALL);
    setRegionId(ALL);
    setDistrictId(ALL);
    setStatus(ALL);
    setPage(1);
  };

  const confirmStatusChange = async () => {
    if (!branchToChangeStatus) return;
    const branch = branchToChangeStatus;
    const isActive = !branch.isActive;
    try {
      await statusMutation.mutateAsync({
        id: branch._id,
        isActive,
      });
      toast.success(
        isActive
          ? "Branch activated successfully."
          : "Branch deactivated successfully.",
      );
      setBranchToChangeStatus(null);
      const refreshedQuery = await query.refetch();
      const lastValidPage = Math.max(
        refreshedQuery.data?.pagination.totalPages ?? 1,
        1,
      );
      setPage((current) => Math.min(current, lastValidPage));
    } catch (error) {
      toast.error(getErrorMessage(error));
    }
  };

  const confirmDelete = async () => {
    if (!branchToDelete) return;
    try {
      await deleteMutation.mutateAsync(branchToDelete._id);
      toast.success("Branch deleted successfully.");
      setBranchToDelete(null);
      if (page > 1 && branches.length === 1) {
        setPage((current) => Math.max(current - 1, 1));
      }
    } catch (error) {
      toast.error(getErrorMessage(error));
    }
  };

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Branches</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Manage branch records and their bank geography.
          </p>
        </div>
        <Button type="button" onClick={() => setShowCreate(true)}>
          Create branch
        </Button>
      </div>

      <Card>
        <CardContent className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="branch-search" className="mb-2 block text-sm font-medium">
              Search branches
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                id="branch-search"
                type="search"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                placeholder="Branch code or name"
                className={`${inputClassName} pl-9`}
              />
            </div>
          </div>

          <div>
            <FilterSelect
              label="Bank"
              value={bankId}
              placeholder="All banks"
              disabled={banksQuery.isLoading || banksQuery.isError}
              onChange={(value) => {
                setBankId(value);
                setRegionId(ALL);
                setDistrictId(ALL);
                setPage(1);
              }}
              options={banks.map((bank) => ({
                value: bank._id,
                label: `${bank.bankName} (${bank.bankCode})`,
              }))}
            />
            <BranchLookupFeedback
              label="Banks"
              isLoading={banksQuery.isLoading}
              isError={banksQuery.isError}
              isFetching={banksQuery.isFetching}
              count={banks.length}
              emptyMessage="No banks are available."
              onRetry={() => void banksQuery.refetch()}
            />
          </div>
          <div>
            <FilterSelect
              label="Region"
              value={regionId}
              placeholder="All regions"
              disabled={
                bankId === ALL ||
                regionsQuery.isLoading ||
                regionsQuery.isError
              }
              onChange={(value) => {
                setRegionId(value);
                setDistrictId(ALL);
                setPage(1);
              }}
              options={regions.map((region) => ({
                value: region._id,
                label: region.name,
              }))}
            />
            <BranchLookupFeedback
              label="Regions"
              enabled={bankId !== ALL}
              isLoading={regionsQuery.isLoading}
              isError={regionsQuery.isError}
              isFetching={regionsQuery.isFetching}
              count={regions.length}
              emptyMessage="No regions are available for this bank."
              onRetry={() => void regionsQuery.refetch()}
            />
          </div>
          <div>
            <FilterSelect
              label="District"
              value={districtId}
              placeholder="All districts"
              disabled={
                regionId === ALL ||
                districtsQuery.isLoading ||
                districtsQuery.isError
              }
              onChange={(value) => {
                setDistrictId(value);
                setPage(1);
              }}
              options={districts.map((district) => ({
                value: district._id,
                label: `${district.districtName} · ${district.pinCode}`,
              }))}
            />
            <BranchLookupFeedback
              label="Districts"
              enabled={regionId !== ALL}
              isLoading={districtsQuery.isLoading}
              isError={districtsQuery.isError}
              isFetching={districtsQuery.isFetching}
              count={districts.length}
              emptyMessage="No districts are available for this region."
              onRetry={() => void districtsQuery.refetch()}
            />
          </div>
          <FilterSelect
            label="Status"
            value={status}
            placeholder="All statuses"
            onChange={(value) => {
              setStatus(value);
              setPage(1);
            }}
            options={[
              { value: "active", label: "Active" },
              { value: "inactive", label: "Inactive" },
            ]}
          />
          {hasFilters && (
            <div className="flex items-end">
              <Button type="button" variant="outline" onClick={clearFilters}>
                Clear filters
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">Branch</th>
                <th scope="col" className="px-4 py-3 font-medium">Bank</th>
                <th scope="col" className="px-4 py-3 font-medium">Region / district</th>
                <th scope="col" className="px-4 py-3 font-medium">Status</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {query.isLoading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-muted-foreground">
                    Loading branches...
                  </td>
                </tr>
              ) : query.isError ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center">
                    <p className="text-destructive">Branches could not be loaded.</p>
                    <Button type="button" variant="outline" className="mt-3" onClick={() => void query.refetch()}>
                      Try again
                    </Button>
                  </td>
                </tr>
              ) : branches.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-muted-foreground">
                    {hasFilters ? "No branches match these filters." : "No branches have been added yet."}
                  </td>
                </tr>
              ) : (
                branches.map((branch) => (
                  <tr key={branch._id} className="align-top">
                    <td className="px-4 py-3">
                      <p className="font-semibold">{branch.branchName}</p>
                      <p className="mt-1 text-muted-foreground">{branch.branchCode}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p>{typeof branch.bankId === "string" ? "Unknown bank" : branch.bankId.bankName}</p>
                      <p className="mt-1 text-muted-foreground">
                        {typeof branch.bankId === "string" ? "" : branch.bankId.bankCode}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p>{typeof branch.regionId === "string" || !branch.regionId ? "Not mapped" : branch.regionId.name}</p>
                      <p className="mt-1 text-muted-foreground">
                        {typeof branch.districtId === "string" || !branch.districtId
                          ? ""
                          : `${branch.districtId.districtName} · ${branch.districtId.pinCode}`}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <BranchStatus active={branch.isActive} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`View ${branch.branchCode}`}
                          onClick={() => setBranchToView(branch)}
                        >
                          <Eye />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Edit ${branch.branchCode}`}
                          onClick={() => setBranchToEdit(branch)}
                        >
                          <Pencil />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`${branch.isActive ? "Deactivate" : "Activate"} ${branch.branchCode}`}
                          disabled={statusMutation.isPending}
                          onClick={() => setBranchToChangeStatus(branch)}
                        >
                          {branch.isActive ? "Deactivate" : "Activate"}
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Delete ${branch.branchCode}`}
                          onClick={() => setBranchToDelete(branch)}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {query.data && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
            <p className="text-sm text-muted-foreground">
              {query.data.pagination.total} branches
              {query.isFetching && (
                <span className="ml-2" role="status">Updating...</span>
              )}
            </p>
            <div className="flex items-center gap-3">
              <span className="text-sm text-muted-foreground">
                Page {Math.min(page, totalPages)} of {totalPages}
              </span>
              <Button
                type="button"
                size="icon"
                variant="outline"
                aria-label="Previous page"
                disabled={page <= 1 || query.isFetching}
                onClick={() => setPage((current) => current - 1)}
              >
                <ChevronLeft />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="outline"
                aria-label="Next page"
                disabled={page >= totalPages || query.isFetching}
                onClick={() => setPage((current) => current + 1)}
              >
                <ChevronRight />
              </Button>
            </div>
          </div>
        )}
      </Card>

      <BranchFormDialog
        key={branchToEdit?._id ?? "new"}
        open={showCreate || Boolean(branchToEdit)}
        branch={branchToEdit}
        onOpenChange={(open) => {
          if (!open) {
            setShowCreate(false);
            setBranchToEdit(null);
          }
        }}
      />

      <Dialog
        open={Boolean(branchToChangeStatus)}
        onOpenChange={(open) => {
          if (!statusMutation.isPending && !open) {
            setBranchToChangeStatus(null);
          }
        }}
      >
        <DialogContent>
          <DialogTitle>
            {branchToChangeStatus?.isActive
              ? "Deactivate branch?"
              : "Activate branch?"}
          </DialogTitle>
          <DialogDescription>
            {branchToChangeStatus
              ? `${branchToChangeStatus.branchName} (${branchToChangeStatus.branchCode}) will be ${
                  branchToChangeStatus.isActive ? "inactive" : "active"
                } and ${
                  branchToChangeStatus.isActive
                    ? "will no longer be available for new operations."
                    : "will become available for operations."
                }`
              : ""}
          </DialogDescription>
          <div className="mt-5 flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={statusMutation.isPending}
              onClick={() => setBranchToChangeStatus(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={branchToChangeStatus?.isActive ? "destructive" : "default"}
              disabled={statusMutation.isPending}
              onClick={() => void confirmStatusChange()}
            >
              {statusMutation.isPending ? "Updating..." : "Confirm"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(branchToDelete)}
        onOpenChange={(open) => {
          if (!deleteMutation.isPending && !open) setBranchToDelete(null);
        }}
      >
        <DialogContent>
          <DialogTitle>Delete branch?</DialogTitle>
          <DialogDescription>
            {branchToDelete
              ? `${branchToDelete.branchName} (${branchToDelete.branchCode}) will be soft deleted and removed from the active registry. Its code remains reserved.`
              : ""}
          </DialogDescription>
          <div className="mt-5 flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={deleteMutation.isPending}
              onClick={() => setBranchToDelete(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => void confirmDelete()}
            >
              {deleteMutation.isPending ? "Deleting..." : "Delete branch"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(branchToView)}
        onOpenChange={(open) => {
          if (!open) setBranchToView(null);
        }}
      >
        <DialogContent>
          <DialogTitle>{branchToView?.branchName ?? "Branch details"}</DialogTitle>
          <DialogDescription>
            Branch code {branchToView?.branchCode}
          </DialogDescription>
          {branchToView && (
            <dl className="mt-4 grid gap-4 sm:grid-cols-2">
              <Detail label="Bank">
                {typeof branchToView.bankId === "string"
                  ? "Unknown bank"
                  : `${branchToView.bankId.bankName} (${branchToView.bankId.bankCode})`}
              </Detail>
              <Detail label="Status">
                {branchToView.isActive ? "Active" : "Inactive"}
              </Detail>
              <Detail label="Region">
                {typeof branchToView.regionId === "string" || !branchToView.regionId
                  ? "Not mapped"
                  : branchToView.regionId.name}
              </Detail>
              <Detail label="District">
                {typeof branchToView.districtId === "string" || !branchToView.districtId
                  ? "Not mapped"
                  : `${branchToView.districtId.districtName} · ${branchToView.districtId.pinCode}`}
              </Detail>
              <Detail label="City">{branchToView.city}</Detail>
              <Detail label="Address">{branchToView.address}</Detail>
              <Detail label="Map coordinates">
                {branchToView.location?.coordinates.join(", ") ?? "Not configured"}
              </Detail>
            </dl>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function FilterSelect({
  label,
  value,
  placeholder,
  options,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string;
  placeholder: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <div>
      <label id={`branch-filter-${label.toLowerCase()}-label`} className="mb-2 block text-sm font-medium">
        {label}
      </label>
      <Select
        value={value}
        onValueChange={(nextValue) => onChange(nextValue ?? ALL)}
        disabled={disabled}
      >
        <SelectTrigger
          aria-labelledby={`branch-filter-${label.toLowerCase()}-label`}
          className="w-full"
        >
          <SelectValue placeholder={placeholder}>
            {value === ALL
              ? placeholder
              : options.find((option) => option.value === value)?.label}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{placeholder}</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words text-sm font-medium">{children}</dd>
    </div>
  );
}
