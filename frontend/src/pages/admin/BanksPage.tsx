import { useMemo, useState } from "react";
import { isAxiosError } from "axios";
import { Landmark, Plus, RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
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
import BankFormDialog from "@/features/banks/components/BankFormDialog";
import { useBanks } from "@/features/banks/hooks/useBanks";
import { useAllRegions } from "@/features/users/hooks/useRegionsByBank";
import { useDistricts } from "@/features/users/hooks/useDistricts";

const ALL_BANKS = "ALL";

function getErrorMessage(error: unknown) {
  if (isAxiosError<{ message?: string }>(error)) {
    return error.response?.data?.message || "The bank request could not be completed.";
  }
  return error instanceof Error
    ? error.message
    : "The bank request could not be completed.";
}

function getRelationshipId(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "_id" in value) {
    const id = (value as { _id?: unknown })._id;
    return typeof id === "string" ? id : undefined;
  }
  return undefined;
}

function getRegionBankId(region: {
  bankId: string | { _id: string };
}) {
  return getRelationshipId(region.bankId);
}

function getDistrictBankId(district: {
  bankId?: string;
  regionId: string | {
    _id: string;
    bankId: string | { _id: string };
  };
}) {
  if (district.bankId) return getRelationshipId(district.bankId);
  if (typeof district.regionId === "object") {
    return getRelationshipId(district.regionId.bankId);
  }
  return undefined;
}

function BankTableSkeleton() {
  return (
    <Card>
      <CardContent className="space-y-3 p-4" role="status">
        {Array.from({ length: 5 }, (_, index) => (
          <div
            key={index}
            className="h-12 animate-pulse rounded bg-muted/50"
          />
        ))}
        <p className="sr-only">Loading banks...</p>
      </CardContent>
    </Card>
  );
}

export default function BanksPage() {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState(ALL_BANKS);
  const [dialogOpen, setDialogOpen] = useState(false);
  const params = {
    ...(search.trim() ? { search: search.trim() } : {}),
    ...(statusFilter !== ALL_BANKS
      ? { isActive: statusFilter === "active" }
      : {}),
  };
  const {
    data: banks = [],
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  } = useBanks(params);
  const {
    data: regions = [],
    isLoading: regionsLoading,
    isError: regionsError,
  } = useAllRegions(true);
  const {
    data: districts = [],
    isLoading: districtsLoading,
    isError: districtsError,
  } = useDistricts(true);
  const regionsByBank = useMemo(() => {
    const grouped = new Map<string, string[]>();
    for (const region of regions) {
      const bankId = getRegionBankId(region);
      if (!bankId) continue;
      const names = grouped.get(bankId) ?? [];
      if (!names.includes(region.name)) names.push(region.name);
      grouped.set(bankId, names);
    }
    for (const names of grouped.values()) names.sort((a, b) => a.localeCompare(b));
    return grouped;
  }, [regions]);
  const districtsByBank = useMemo(() => {
    const grouped = new Map<string, string[]>();
    for (const district of districts) {
      const bankId = getDistrictBankId(district);
      if (!bankId) continue;
      const names = grouped.get(bankId) ?? [];
      if (!names.includes(district.districtName)) names.push(district.districtName);
      grouped.set(bankId, names);
    }
    for (const names of grouped.values()) names.sort((a, b) => a.localeCompare(b));
    return grouped;
  }, [districts]);
  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Banks</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Manage bank master information used by ATMs.
          </p>
        </div>
        <Button type="button" onClick={() => setDialogOpen(true)}>
          <Plus />
          Add Bank
        </Button>
      </div>

      <Card>
        <CardContent className="grid gap-4 p-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
          <div>
            <label
              htmlFor="bank-search"
              className="mb-2 block text-sm font-medium"
            >
              Search banks
            </label>
            <input
              id="bank-search"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Bank name or code"
              className="h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </div>
          <div>
            <label className="mb-2 block text-sm font-medium">Status</label>
            <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value ?? ALL_BANKS)}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="All banks" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_BANKS}>All banks</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="inactive">Inactive</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {isLoading ? (
        <BankTableSkeleton />
      ) : isError ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-3 p-6">
            <div>
              <p className="font-medium text-destructive">Failed to load banks.</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {getErrorMessage(error)}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => void refetch()}
              disabled={isFetching}
            >
              <RefreshCw className={isFetching ? "animate-spin" : ""} />
              {isFetching ? "Retrying..." : "Retry"}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Bank List</CardTitle>
            <span className="text-sm text-muted-foreground">
              {banks.length} {banks.length === 1 ? "bank" : "banks"}
            </span>
          </CardHeader>
          {banks.length === 0 ? (
            <CardContent className="flex flex-col items-center px-6 py-14 text-center">
              <div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Landmark className="size-6" />
              </div>
              <h2 className="mt-4 text-lg font-semibold">
                {search.trim() || statusFilter !== ALL_BANKS
                  ? "No matching banks."
                  : "No banks yet."}
              </h2>
              <p className="mt-2 max-w-md text-sm text-muted-foreground">
                {search.trim() || statusFilter !== ALL_BANKS
                  ? "Try changing the search term or status filter."
                  : "Add a bank to make it available for ATM records."}
              </p>
            </CardContent>
          ) : (
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full min-w-240 text-sm">
                  <thead className="border-y bg-muted/40">
                    <tr>
                      <th className="px-4 py-3 text-left font-medium">Bank Name</th>
                      <th className="px-4 py-3 text-left font-medium">Bank Code</th>
                      <th className="px-4 py-3 text-left font-medium">Regions</th>
                      <th className="px-4 py-3 text-left font-medium">Districts</th>
                      <th className="px-4 py-3 text-left font-medium">Contact</th>
                      <th className="px-4 py-3 text-left font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {banks.map((bank) => (
                      <tr key={bank._id} className="border-b last:border-0">
                        <td className="px-4 py-3 font-medium">
                          <Link className="text-primary hover:underline" to={`/admin/banks/${bank._id}`}>{bank.bankName || "Unnamed bank"}</Link>
                        </td>
                        <td className="px-4 py-3 font-mono">
                          {bank.bankCode || "—"}
                        </td>
                        <td className="max-w-64 px-4 py-3 align-top">
                          {regionsLoading ? (
                            <span className="text-muted-foreground">Loading...</span>
                          ) : regionsError ? (
                            <span className="text-destructive">Unavailable</span>
                          ) : (regionsByBank.get(bank._id) ?? []).length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {(regionsByBank.get(bank._id) ?? []).map((name) => (
                                <Badge key={name} variant="outline" className="max-w-52 whitespace-normal">
                                  {name}
                                </Badge>
                              ))}
                            </div>
                          ) : (
                            <span className="text-muted-foreground">None</span>
                          )}
                        </td>
                        <td className="max-w-64 px-4 py-3 align-top">
                          {districtsLoading ? (
                            <span className="text-muted-foreground">Loading...</span>
                          ) : districtsError ? (
                            <span className="text-destructive">Unavailable</span>
                          ) : (districtsByBank.get(bank._id) ?? []).length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {(districtsByBank.get(bank._id) ?? []).map((name) => (
                                <Badge key={name} variant="outline" className="max-w-52 whitespace-normal">
                                  {name}
                                </Badge>
                              ))}
                            </div>
                          ) : (
                            <span className="text-muted-foreground">None</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {bank.contactEmail || bank.contactPhone ? (
                            <div>
                              {bank.contactEmail && <p>{bank.contactEmail}</p>}
                              {bank.contactPhone && (
                                <p className="text-xs text-muted-foreground">
                                  {bank.contactPhone}
                                </p>
                              )}
                            </div>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={bank.isActive ? "secondary" : "outline"}>
                            {bank.isActive ? "Active" : "Inactive"}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          )}
        </Card>
      )}

      <BankFormDialog bank={null}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
      />

    </div>
  );
}
