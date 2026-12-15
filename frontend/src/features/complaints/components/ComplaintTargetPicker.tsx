import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useBanks } from "@/features/banks/hooks/useBanks";
import { useBranches } from "@/features/branches/hooks/useBranches";
import type { Branch } from "@/features/branches/types/branch.types";
import { getATMDisplayId } from "@/features/atms/atmDisplay.utils";
import { useScopedATMs } from "@/features/atms/hooks/useScopedATMs";
import type { ATM } from "@/features/atms/types/atm.types";
import { useDistricts } from "@/features/users/hooks/useDistricts";
import { useRegionsByBank } from "@/features/users/hooks/useRegionsByBank";

const ALL_FILTER_VALUE = "__all__";
const PAGE_SIZE = 10;

interface SearchOption<T> {
  id: string;
  label: string;
  details: string;
  value: T;
}

interface SearchableComboboxProps<T> {
  id: string;
  label: string;
  placeholder: string;
  query: string;
  onQueryChange: (value: string) => void;
  selected: SearchOption<T> | null;
  options: SearchOption<T>[];
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  onRetry: () => void;
  emptyMessage: string;
  page: number;
  pageCount: number;
  total: number;
  onPageChange: (page: number) => void;
  disabled: boolean;
  error?: string;
  onSelect: (value: T | null) => void;
}

function SearchableCombobox<T>({
  id,
  label,
  placeholder,
  query,
  onQueryChange,
  selected,
  options,
  isLoading,
  isFetching,
  isError,
  onRetry,
  emptyMessage,
  page,
  pageCount,
  total,
  onPageChange,
  disabled,
  error,
  onSelect,
}: SearchableComboboxProps<T>) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const listboxId = `${id}-options`;

  useEffect(() => {
    setActiveIndex(-1);
  }, [options, query]);

  const selectOption = (option: SearchOption<T>) => {
    onSelect(option.value);
    onQueryChange("");
    setIsOpen(false);
    setActiveIndex(-1);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((index) => Math.min(index + 1, options.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter" && isOpen && options[activeIndex]) {
      event.preventDefault();
      selectOption(options[activeIndex]);
    } else if (event.key === "Escape") {
      setIsOpen(false);
      setActiveIndex(-1);
    }
  };

  return (
    <div
      className="relative"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setIsOpen(false);
          setActiveIndex(-1);
        }
      }}
    >
      <label
        htmlFor={id}
        className="mb-2 block text-sm font-medium"
      >
        {label}
      </label>
      <div className="flex min-h-9 items-center gap-2 rounded-lg border border-input bg-transparent px-3 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
        <input
          id={id}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-activedescendant={
            isOpen && activeIndex >= 0
              ? `${listboxId}-option-${activeIndex}`
              : undefined
          }
          autoComplete="off"
          value={isOpen ? query : (selected?.label ?? "")}
          placeholder={placeholder}
          disabled={disabled}
          onFocus={() => {
            setIsOpen(true);
            onQueryChange("");
          }}
          onChange={(event) => {
            onQueryChange(event.target.value);
            setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
        />
        {selected && (
          <button
            type="button"
            aria-label={`Clear selected ${label.toLowerCase()}`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              onSelect(null);
              onQueryChange("");
              setIsOpen(false);
            }}
            disabled={disabled}
            className="shrink-0 rounded px-1 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Clear
          </button>
        )}
      </div>
      {selected && isOpen && (
        <p className="mt-1 text-sm text-muted-foreground" role="status">
          Selected: {selected.label}
        </p>
      )}
      {error && (
        <p className="mt-1 text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      {isOpen && (
        <div className="absolute z-50 mt-1 w-full rounded-lg border border-border bg-popover text-popover-foreground shadow-md">
          {isFetching && !isLoading && (
            <p className="px-3 py-2 text-sm text-muted-foreground" role="status">
              Updating results...
            </p>
          )}
          {isLoading ? (
            <p className="px-3 py-3 text-sm text-muted-foreground" role="status">
              Loading {label.toLowerCase()} options…
            </p>
          ) : isError ? (
            <div className="flex items-center justify-between gap-3 px-3 py-3">
              <p className="text-sm text-destructive" role="alert">
                {label} options could not be loaded.
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onRetry}
                disabled={isFetching}
              >
                Retry
              </Button>
            </div>
          ) : options.length === 0 ? (
            <p className="px-3 py-3 text-sm text-muted-foreground" role="status">
              {emptyMessage}
            </p>
          ) : (
            <>
              <div id={listboxId} role="listbox" aria-label={`${label} options`}>
                {options.map((option, index) => (
                  <div
                    id={`${listboxId}-option-${index}`}
                    key={option.id}
                    role="option"
                    aria-selected={selected?.id === option.id}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => selectOption(option)}
                    className={`cursor-pointer px-3 py-2 text-sm outline-none ${
                      activeIndex === index
                        ? "bg-accent text-accent-foreground"
                        : "hover:bg-muted"
                    }`}
                  >
                    <span className="block font-medium">{option.label}</span>
                    {option.details && (
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {option.details}
                      </span>
                    )}
                  </div>
                ))}
              </div>
              {pageCount > 1 && (
                <div className="flex items-center justify-between gap-2 border-t border-border px-3 py-2">
                  <span className="text-xs text-muted-foreground">
                    Showing {(page - 1) * PAGE_SIZE + 1}–
                    {Math.min(page * PAGE_SIZE, total)} of {total}
                  </span>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onPageChange(page - 1)}
                      disabled={page <= 1 || isFetching}
                    >
                      Previous
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onPageChange(page + 1)}
                      disabled={page >= pageCount || isFetching}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function FilterSelect({
  id,
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options: Array<{ id: string; label: string }>;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const [lastResolvedOption, setLastResolvedOption] = useState<{
    id: string;
    label: string;
  } | null>(null);
  const selectedOption = options.find((option) => option.id === value);
  const allLabel = `All ${label.toLowerCase()}s`;
  const selectedLabel = selectedOption?.label ??
    (lastResolvedOption?.id === value
      ? lastResolvedOption.label
      : `${label} unavailable`);

  useEffect(() => {
    if (selectedOption) {
      setLastResolvedOption({
        id: selectedOption.id,
        label: selectedOption.label,
      });
    }
  }, [selectedOption?.id, selectedOption?.label]);

  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-sm font-medium">
        {label}
      </label>
      <Select
        value={value || ALL_FILTER_VALUE}
        onValueChange={(selectedValue) =>
          onChange(
            selectedValue && selectedValue !== ALL_FILTER_VALUE
              ? selectedValue
              : "",
          )
        }
        disabled={disabled}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue placeholder={allLabel}>
            {value ? selectedLabel : allLabel}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_FILTER_VALUE}>
            All {label.toLowerCase()}s
          </SelectItem>
          {options.map((option) => (
            <SelectItem key={option.id} value={option.id}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function getATMOption(atm: ATM): SearchOption<ATM> {
  const displayId = getATMDisplayId(atm);
  const otherIdentifier =
    atm.atmId && atm.atmId !== displayId ? `ATM ID ${atm.atmId}` : "";
  const details = [
    otherIdentifier,
    atm.city,
    atm.districtId?.districtName,
    atm.regionId?.name,
    atm.bankId?.bankName,
    atm.address,
  ]
    .filter(Boolean)
    .join(" · ");

  return {
    id: atm._id,
    label: [displayId, atm.locationName].filter(Boolean).join(" · "),
    details,
    value: atm,
  };
}

function getBranchOption(branch: Branch): SearchOption<Branch> {
  const bank =
    typeof branch.bankId === "string" ? undefined : branch.bankId?.bankName;
  const region =
    typeof branch.regionId === "string" ? undefined : branch.regionId?.name;
  const district =
    typeof branch.districtId === "string"
      ? undefined
      : branch.districtId?.districtName;

  return {
    id: branch._id,
    label: `${branch.branchCode} · ${branch.branchName}`,
    details: [
      branch.city,
      district,
      region,
      bank,
      branch.geographyStatus === "UNMAPPED" ? "Geography not mapped" : "",
      branch.address,
    ]
      .filter(Boolean)
      .join(" · "),
    value: branch,
  };
}

export default function ComplaintTargetPicker({
  targetType,
  selectedATM,
  selectedBranch,
  onATMChange,
  onBranchChange,
  atmError,
  branchError,
  disabled = false,
}: {
  targetType: "ATM" | "BRANCH";
  selectedATM: ATM | null;
  selectedBranch: Branch | null;
  onATMChange: (atm: ATM | null) => void;
  onBranchChange: (branch: Branch | null) => void;
  atmError?: string;
  branchError?: string;
  disabled?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [bankFilter, setBankFilter] = useState("");
  const [regionFilter, setRegionFilter] = useState("");
  const [districtFilter, setDistrictFilter] = useState("");
  const [page, setPage] = useState(1);
  const isATMTarget = targetType === "ATM";

  const banksQuery = useBanks();
  const banks = banksQuery.data ?? [];
  const regionsQuery = useRegionsByBank(bankFilter, true);
  const regions = regionsQuery.data ?? [];
  const districtsQuery = useDistricts(
    Boolean(regionFilter),
    regionFilter || undefined,
  );
  const districts = districtsQuery.data ?? [];

  const atmQuery = useScopedATMs(
    {
      search: debouncedSearch || undefined,
      bankId: bankFilter || undefined,
      regionId: regionFilter || undefined,
      districtId: districtFilter || undefined,
      assignmentStatus: "all",
      page,
      limit: PAGE_SIZE,
    },
    isATMTarget,
  );
  const branchQuery = useBranches(
    {
      search: debouncedSearch || undefined,
      bankId: bankFilter || undefined,
      regionId: regionFilter || undefined,
      districtId: districtFilter || undefined,
      isActive: true,
      page,
      limit: PAGE_SIZE,
    },
    { enabled: !isATMTarget },
  );

  const atmOptions = useMemo(
    () =>
      (atmQuery.data?.atms ?? []).map(getATMOption),
    [atmQuery.data?.atms],
  );
  const branchOptions = useMemo(
    () =>
      (branchQuery.data?.branches ?? [])
        .filter((branch) => branch.isActive && !branch.isDeleted)
        .map(getBranchOption),
    [branchQuery.data?.branches],
  );
  const selectedATMOption = selectedATM ? getATMOption(selectedATM) : null;
  const selectedBranchOption = selectedBranch
    ? getBranchOption(selectedBranch)
    : null;
  const bankOptions = banks.map((bank) => ({
    id: bank._id,
    label: `${bank.bankName} (${bank.bankCode})`,
  }));
  const regionOptions = regions.map((region) => ({
    id: region._id,
    label: region.name,
  }));
  const districtOptions = districts.map((district) => ({
    id: district._id,
    label: `${district.districtName}${district.pinCode ? ` · ${district.pinCode}` : ""}`,
  }));
  const total = isATMTarget
    ? (atmQuery.data?.pagination.total ?? 0)
    : (branchQuery.data?.pagination.total ?? 0);
  const pageCount = Math.max(
    isATMTarget
      ? (atmQuery.data?.pagination.totalPages ?? 1)
      : (branchQuery.data?.pagination.totalPages ?? 1),
    1,
  );

  useEffect(() => {
    const timeout = window.setTimeout(
      () => setDebouncedSearch(search.trim()),
      300,
    );
    return () => window.clearTimeout(timeout);
  }, [search]);

  useEffect(() => {
    setSearch("");
    setDebouncedSearch("");
    setBankFilter("");
    setRegionFilter("");
    setDistrictFilter("");
    setPage(1);
  }, [targetType]);

  const handleSearchChange = (value: string) => {
    setSearch(value);
    setPage(1);
  };

  const handleBankChange = (value: string) => {
    setBankFilter(value);
    setRegionFilter("");
    setDistrictFilter("");
    setPage(1);
  };

  const handleRegionChange = (value: string) => {
    setRegionFilter(value);
    setDistrictFilter("");
    setPage(1);
  };

  const handleDistrictChange = (value: string) => {
    setDistrictFilter(value);
    setPage(1);
  };

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <FilterSelect
          id="complaint-target-bank-filter"
          label="Bank"
          value={bankFilter}
          options={bankOptions}
          disabled={disabled || banksQuery.isLoading || banksQuery.isError}
          onChange={handleBankChange}
        />
        <FilterSelect
          id="complaint-target-region-filter"
          label="Region"
          value={regionFilter}
          options={regionOptions}
          disabled={
            disabled ||
            !bankFilter ||
            regionsQuery.isLoading ||
            regionsQuery.isError
          }
          onChange={handleRegionChange}
        />
        <FilterSelect
          id="complaint-target-district-filter"
          label="District"
          value={districtFilter}
          options={districtOptions}
          disabled={
            disabled ||
            !regionFilter ||
            districtsQuery.isLoading ||
            districtsQuery.isError
          }
          onChange={handleDistrictChange}
        />
      </div>

      {banksQuery.isError && (
        <div className="flex items-center justify-between gap-3 text-sm text-destructive" role="alert">
          <span>Bank filters could not be loaded.</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void banksQuery.refetch()}
            disabled={banksQuery.isFetching}
          >
            Retry banks
          </Button>
        </div>
      )}
      {bankFilter && regionsQuery.isError && (
        <div className="flex items-center justify-between gap-3 text-sm text-destructive" role="alert">
          <span>Region filters could not be loaded.</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void regionsQuery.refetch()}
            disabled={regionsQuery.isFetching}
          >
            Retry regions
          </Button>
        </div>
      )}
      {regionFilter && districtsQuery.isError && (
        <div className="flex items-center justify-between gap-3 text-sm text-destructive" role="alert">
          <span>District filters could not be loaded.</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void districtsQuery.refetch()}
            disabled={districtsQuery.isFetching}
          >
            Retry districts
          </Button>
        </div>
      )}

      {isATMTarget ? (
        <SearchableCombobox
          id="complaint-atm-search"
          label="ATM"
          placeholder="Search ATM ID, client ID, or location"
          query={search}
          onQueryChange={handleSearchChange}
          selected={selectedATMOption}
          options={atmOptions}
          isLoading={atmQuery.isLoading}
          isFetching={atmQuery.isFetching}
          isError={atmQuery.isError}
          onRetry={() => void atmQuery.refetch()}
          emptyMessage={
            debouncedSearch || bankFilter || regionFilter || districtFilter
              ? "No ATMs match this search and these filters."
              : "No ATMs are available."
          }
          page={page}
          pageCount={pageCount}
          total={total}
          onPageChange={setPage}
          disabled={disabled}
          error={atmError}
          onSelect={onATMChange}
        />
      ) : (
        <SearchableCombobox
          id="complaint-branch-search"
          label="Branch"
          placeholder="Search Branch Code or Branch Name"
          query={search}
          onQueryChange={handleSearchChange}
          selected={selectedBranchOption}
          options={branchOptions}
          isLoading={branchQuery.isLoading}
          isFetching={branchQuery.isFetching}
          isError={branchQuery.isError}
          onRetry={() => void branchQuery.refetch()}
          emptyMessage={
            debouncedSearch || bankFilter || regionFilter || districtFilter
              ? "No active Branches match this search and these filters."
              : "No active Branches are available."
          }
          page={page}
          pageCount={pageCount}
          total={total}
          onPageChange={setPage}
          disabled={disabled}
          error={branchError}
          onSelect={(branch) => {
            if (branch && (!branch.isActive || branch.isDeleted)) return;
            onBranchChange(branch);
          }}
        />
      )}
    </div>
  );
}
