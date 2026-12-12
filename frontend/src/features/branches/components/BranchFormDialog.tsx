import { useEffect } from "react";
import { isAxiosError } from "axios";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
import BranchLookupFeedback from "./BranchLookupFeedback";
import { useCreateBranch, useUpdateBranch } from "../hooks/useBranches";
import type { Branch, CreateBranchData } from "../types/branch.types";
import { branchFormSchema, type BranchFormValues } from "../types/branch.schema";

const UNMAPPED = "unmapped";

const idOf = (value: string | { _id: string } | null | undefined) =>
  typeof value === "string" ? value : value?._id ?? "";

const inputClassName =
  "h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

function getErrorMessage(error: unknown) {
  if (isAxiosError<{ message?: string }>(error)) {
    return error.response?.data?.message || "Unable to save the branch.";
  }
  return error instanceof Error ? error.message : "Unable to save the branch.";
}

export default function BranchFormDialog({
  open,
  branch,
  onOpenChange,
}: {
  open: boolean;
  branch: Branch | null;
  onOpenChange: (open: boolean) => void;
}) {
  const createMutation = useCreateBranch();
  const updateMutation = useUpdateBranch();
  const isPending = createMutation.isPending || updateMutation.isPending;
  const {
    register,
    handleSubmit,
    reset,
    setValue,
    control,
    formState: { errors },
  } = useForm<BranchFormValues>({
    resolver: zodResolver(branchFormSchema),
    defaultValues: {
      branchCode: "",
      branchName: "",
      bankId: "",
      regionId: UNMAPPED,
      districtId: UNMAPPED,
      address: "",
      city: "",
      longitude: "",
      latitude: "",
    },
  });
  const bankId = useWatch({ control, name: "bankId" });
  const regionId = useWatch({ control, name: "regionId" });
  const districtId = useWatch({ control, name: "districtId" });
  const {
    data: banks = [],
    isLoading: isBanksLoading,
    isError: isBanksError,
    isFetching: isBanksFetching,
    refetch: refetchBanks,
  } = useBanks();
  const {
    data: regions = [],
    isLoading: isRegionsLoading,
    isError: isRegionsError,
    isFetching: isRegionsFetching,
    refetch: refetchRegions,
  } = useRegionsByBank(bankId, true);
  const {
    data: districts = [],
    isLoading: isDistrictsLoading,
    isError: isDistrictsError,
    isFetching: isDistrictsFetching,
    refetch: refetchDistricts,
  } = useDistricts(true, regionId && regionId !== UNMAPPED ? regionId : undefined);

  useEffect(() => {
    if (!open) return;
    reset({
      branchCode: branch?.branchCode ?? "",
      branchName: branch?.branchName ?? "",
      bankId: idOf(branch?.bankId),
      regionId: idOf(branch?.regionId) || UNMAPPED,
      districtId: idOf(branch?.districtId) || UNMAPPED,
      address: branch?.address ?? "",
      city: branch?.city ?? "",
      longitude:
        branch?.location?.coordinates[0] !== undefined
          ? String(branch.location.coordinates[0])
          : "",
      latitude:
        branch?.location?.coordinates[1] !== undefined
          ? String(branch.location.coordinates[1])
          : "",
    });
  }, [branch, open, reset]);

  const onSubmit = async (values: BranchFormValues) => {
    const data: CreateBranchData = {
      branchCode: values.branchCode.trim().toUpperCase(),
      branchName: values.branchName.trim(),
      bankId: values.bankId,
      regionId: values.regionId === UNMAPPED ? null : values.regionId,
      districtId: values.districtId === UNMAPPED ? null : values.districtId,
      address: values.address.trim(),
      city: values.city.trim(),
    };
    if (values.longitude && values.latitude) {
      data.location = {
        type: "Point",
        coordinates: [Number(values.longitude), Number(values.latitude)],
      };
    } else if (branch) {
      data.location = null;
    }

    try {
      if (branch) {
        await updateMutation.mutateAsync({ id: branch._id, data });
        toast.success("Branch updated successfully.");
      } else {
        await createMutation.mutateAsync(data);
        toast.success("Branch created successfully.");
      }
      onOpenChange(false);
    } catch (error) {
      toast.error(getErrorMessage(error));
    }
  };

  const fieldError = (name: keyof BranchFormValues) =>
    errors[name] ? (
      <p className="mt-1 text-sm text-destructive" role="alert">
        {errors[name]?.message}
      </p>
    ) : null;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!isPending) onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <div className="space-y-2">
          <DialogTitle>{branch ? "Edit branch" : "Create branch"}</DialogTitle>
          <DialogDescription>
            Set the branch identifier, bank hierarchy, and physical address.
          </DialogDescription>
        </div>
        <form
          onSubmit={handleSubmit(onSubmit)}
          className="mt-5 grid gap-4 sm:grid-cols-2"
        >
          <div>
            <label htmlFor="branch-code" className="mb-2 block text-sm font-medium">
              Branch code *
            </label>
            <input id="branch-code" autoComplete="off" {...register("branchCode")} className={inputClassName} />
            {fieldError("branchCode")}
          </div>
          <div>
            <label htmlFor="branch-name" className="mb-2 block text-sm font-medium">
              Branch name *
            </label>
            <input id="branch-name" {...register("branchName")} className={inputClassName} />
            {fieldError("branchName")}
          </div>

          <div>
            <label className="mb-2 block text-sm font-medium" id="branch-bank-label">
              Bank *
            </label>
            <Select
              value={bankId}
              onValueChange={(value) => {
                setValue("bankId", value ?? "", { shouldValidate: true });
                setValue("regionId", UNMAPPED, { shouldValidate: true });
                setValue("districtId", UNMAPPED, { shouldValidate: true });
              }}
              disabled={isBanksLoading || isBanksError || banks.length === 0}
            >
              <SelectTrigger aria-labelledby="branch-bank-label" className="w-full">
                <SelectValue
                  placeholder={
                    isBanksLoading
                      ? "Loading banks..."
                      : isBanksError
                        ? "Bank list unavailable"
                        : "Select a bank"
                  }
                >
                  {banks.find((bank) => bank._id === bankId)?.bankName}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {banks.map((bank) => (
                  <SelectItem key={bank._id} value={bank._id}>
                    {bank.bankName} ({bank.bankCode})
                    {!bank.isActive ? " · Inactive" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {fieldError("bankId")}
            <BranchLookupFeedback
              label="Banks"
              isLoading={isBanksLoading}
              isError={isBanksError}
              isFetching={isBanksFetching}
              count={banks.length}
              emptyMessage="No banks are available."
              onRetry={() => void refetchBanks()}
            />
          </div>

          <div>
            <label className="mb-2 block text-sm font-medium" id="branch-region-label">
              Region
            </label>
            <Select
              value={regionId}
              onValueChange={(value) => {
                setValue("regionId", value ?? UNMAPPED, { shouldValidate: true });
                setValue("districtId", UNMAPPED, { shouldValidate: true });
              }}
              disabled={!bankId || isRegionsLoading || isRegionsError}
            >
              <SelectTrigger aria-labelledby="branch-region-label" className="w-full">
                <SelectValue placeholder="Select a region or leave unmapped">
                  {regionId === UNMAPPED
                    ? "Not mapped"
                    : regions.find((region) => region._id === regionId)?.name}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={UNMAPPED}>Not mapped</SelectItem>
                {regions.map((region) => (
                  <SelectItem key={region._id} value={region._id}>
                    {region.name}{!region.isActive ? " · Inactive" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {fieldError("regionId")}
            <BranchLookupFeedback
              label="Regions"
              enabled={Boolean(bankId)}
              isLoading={isRegionsLoading}
              isError={isRegionsError}
              isFetching={isRegionsFetching}
              count={regions.length}
              emptyMessage="No regions are available for this bank."
              onRetry={() => void refetchRegions()}
            />
          </div>

          <div>
            <label className="mb-2 block text-sm font-medium" id="branch-district-label">
              District
            </label>
            <Select
              value={regionId === UNMAPPED ? UNMAPPED : districtId}
              onValueChange={(value) =>
                setValue("districtId", value ?? UNMAPPED, { shouldValidate: true })
              }
              disabled={!regionId || regionId === UNMAPPED || isDistrictsLoading || isDistrictsError}
            >
              <SelectTrigger aria-labelledby="branch-district-label" className="w-full">
                <SelectValue placeholder="Select a district or leave unmapped">
                  {regionId === UNMAPPED
                    ? "Not mapped"
                    : districts.find((district) => district._id === districtId)?.districtName}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={UNMAPPED}>Not mapped</SelectItem>
                {districts.map((district) => (
                  <SelectItem key={district._id} value={district._id}>
                    {district.districtName} · {district.pinCode}
                    {!district.isActive ? " · Inactive" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {fieldError("districtId")}
            <BranchLookupFeedback
              label="Districts"
              enabled={Boolean(regionId && regionId !== UNMAPPED)}
              isLoading={isDistrictsLoading}
              isError={isDistrictsError}
              isFetching={isDistrictsFetching}
              count={districts.length}
              emptyMessage="No districts are available for this region."
              onRetry={() => void refetchDistricts()}
            />
          </div>

          <div>
            <label htmlFor="branch-city" className="mb-2 block text-sm font-medium">
              City *
            </label>
            <input id="branch-city" {...register("city")} className={inputClassName} />
            {fieldError("city")}
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="branch-address" className="mb-2 block text-sm font-medium">
              Address *
            </label>
            <textarea
              id="branch-address"
              rows={3}
              {...register("address")}
              className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            />
            {fieldError("address")}
          </div>

          <fieldset className="grid gap-4 sm:col-span-2 sm:grid-cols-2">
            <legend className="mb-2 text-sm font-medium">Map location (optional)</legend>
            <div>
              <label htmlFor="branch-longitude" className="mb-2 block text-sm font-medium">
                Longitude
              </label>
              <input
                id="branch-longitude"
                type="number"
                step="any"
                {...register("longitude")}
                className={inputClassName}
              />
              {fieldError("longitude")}
            </div>
            <div>
              <label htmlFor="branch-latitude" className="mb-2 block text-sm font-medium">
                Latitude
              </label>
              <input
                id="branch-latitude"
                type="number"
                step="any"
                {...register("latitude")}
                className={inputClassName}
              />
              {fieldError("latitude")}
            </div>
            {errors.root?.message && (
              <p className="text-sm text-destructive sm:col-span-2" role="alert">
                {errors.root.message}
              </p>
            )}
          </fieldset>

          <div className="flex justify-end gap-2 pt-2 sm:col-span-2">
            <Button
              type="button"
              variant="outline"
              disabled={isPending}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? "Saving..." : branch ? "Save changes" : "Create branch"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
