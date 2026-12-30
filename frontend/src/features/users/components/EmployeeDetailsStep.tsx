import { useForm } from "react-hook-form";
import type { EmployeeDetailsForm } from "../types/user.types";
import { useDistricts } from "../hooks/useDistricts";
import { useAllRegions } from "../hooks/useAllRegions";
import { useATMs } from "../../atms/hooks/useATMs";
import { useEffect, useMemo, useState } from "react";
import SupervisorSelect from "@/features/employees/components/SupervisorSelect";
import EmployeeProfilePhotoInput from "@/features/employees/components/EmployeeProfilePhotoInput";
import {
  employeeProfileFormSchema,
  employeeProfilePayload,
} from "@/features/employees/employeeProfile.schema";
import { getATMDisplayId } from "@/features/atms/atmDisplay.utils";
import type { ATM } from "@/features/atms/types/atm.types";
import type { District } from "../types/district.types";

interface EmployeeDetailsStepProps {
  defaultValues: EmployeeDetailsForm;
  onSubmit: (data: EmployeeDetailsForm) => void | Promise<void>;
  onBack: () => void;
  employeeName?: string;
  isCreating?: boolean;
}

const EMPTY_ATMS: ATM[] = [];
const EMPTY_DISTRICTS: District[] = [];

function getDistrictRegionId(district: District) {
  return typeof district.regionId === "string"
    ? district.regionId
    : district.regionId?._id;
}

export default function EmployeeDetailsStep({
  defaultValues,
  onSubmit,
  onBack,
  employeeName = "Employee",
  isCreating = false,
}: EmployeeDetailsStepProps) {
  const {
    register,
    handleSubmit,
    watch,
    getValues,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<EmployeeDetailsForm>({
    defaultValues,
  });
  const profilePhoto = watch("profilePhoto");
  const [profileValidationError, setProfileValidationError] = useState("");
  const selectedDistrictIds = watch("districtIds") ?? [];
  const selectedRegionIds = watch("regionIds") ?? [];
  const selectedAtmIds = watch("assignedAtmIds") ?? [];
  const selectedDistrictIdsKey = selectedDistrictIds.join("|");
  const selectedRegionIdsKey = selectedRegionIds.join("|");
  const selectedAtmIdsKey = selectedAtmIds.join("|");
  const districtsQuery = useDistricts(
    selectedRegionIds.length > 0,
    selectedRegionIds,
  );
  const districts = districtsQuery.data ?? EMPTY_DISTRICTS;
  const isDistrictsLoading = districtsQuery.isLoading;

  const atmsQuery = useATMs();
  const atms = atmsQuery.data ?? EMPTY_ATMS;
  const isATMsLoading = atmsQuery.isLoading;
  const { data: regions = [], isLoading: isRegionsLoading } = useAllRegions();

  const districtRegionIdsById = useMemo(
    () =>
      new Map(
        districts.map((district) => [
          district._id,
          getDistrictRegionId(district),
        ]),
      ),
    [districts],
  );
  const validDistrictIds = useMemo(
    () => new Set(districts.map((district) => district._id)),
    [districts],
  );
  const selectedDistrictIdSet = useMemo(
    () => new Set(selectedDistrictIdsKey ? selectedDistrictIdsKey.split("|") : []),
    [selectedDistrictIdsKey],
  );
  const selectedRegionIdSet = useMemo(
    () => new Set(selectedRegionIdsKey ? selectedRegionIdsKey.split("|") : []),
    [selectedRegionIdsKey],
  );
  const visibleAtmIds = useMemo(
    () =>
      new Set(
        atms
          .filter((atm) => {
            const districtMatch =
              selectedDistrictIdSet.size > 0 &&
              !!atm.districtId &&
              selectedDistrictIdSet.has(atm.districtId._id);
            const regionMatch =
              selectedRegionIdSet.size === 0 ||
              (!!atm.regionId && selectedRegionIdSet.has(atm.regionId._id));
            return districtMatch && regionMatch;
          })
          .map((atm) => atm._id),
      ),
    [atms, selectedDistrictIdSet, selectedRegionIdSet],
  );

  useEffect(() => {
    const currentRegionIds = getValues("regionIds") ?? [];
    const currentDistrictIds = getValues("districtIds") ?? [];
    if (currentRegionIds.length === 0) {
      if (currentDistrictIds.length > 0) {
        setValue("districtIds", [], { shouldDirty: true });
      }
      return;
    }

    if (!districtsQuery.isSuccess) return;

    const nextDistrictIds = currentDistrictIds.filter((id) =>
      validDistrictIds.has(id),
    );
    if (nextDistrictIds.length !== currentDistrictIds.length) {
      setValue("districtIds", nextDistrictIds, { shouldDirty: true });
    }
  }, [
    districtsQuery.isSuccess,
    districtsQuery.dataUpdatedAt,
    getValues,
    selectedDistrictIdsKey,
    selectedRegionIdsKey,
    setValue,
    validDistrictIds,
  ]);

  const updateRegionSelection = (regionId: string, selected: boolean) => {
    const nextRegionIds = selected
      ? [...new Set([...selectedRegionIds, regionId])]
      : selectedRegionIds.filter((id) => id !== regionId);
    const nextDistrictIds = selectedDistrictIds.filter((districtId) => {
      const districtRegionId = districtRegionIdsById.get(districtId);
      return !districtRegionId || nextRegionIds.includes(districtRegionId);
    });

    setValue("regionIds", nextRegionIds, {
      shouldDirty: true,
      shouldValidate: true,
    });
    if (nextDistrictIds.length !== selectedDistrictIds.length) {
      setValue("districtIds", nextDistrictIds, { shouldDirty: true });
    }
  };

  const filteredATMs = atms.filter((atm) => visibleAtmIds.has(atm._id));

  useEffect(() => {
    if (!atmsQuery.isSuccess) return;

    const currentSelectedAtmIds = getValues("assignedAtmIds") ?? [];
    const nextSelectedAtmIds = currentSelectedAtmIds.filter((id) =>
      visibleAtmIds.has(id),
    );
    if (currentSelectedAtmIds.length !== nextSelectedAtmIds.length) {
      setValue("assignedAtmIds", nextSelectedAtmIds);
    }
  }, [
    atmsQuery.dataUpdatedAt,
    atmsQuery.isSuccess,
    getValues,
    selectedAtmIdsKey,
    setValue,
    visibleAtmIds,
  ]);

  const submitEmployee = (data: EmployeeDetailsForm) => {
    const parsedProfile = employeeProfileFormSchema.safeParse(data.profile);
    if (!parsedProfile.success) {
      setProfileValidationError(
        parsedProfile.error.issues
          .map(({ path, message }) => `${path.join(".")}: ${message}`)
          .join(" · "),
      );
      return;
    }

    setProfileValidationError("");
    return onSubmit({
      ...data,
      ...employeeProfilePayload(parsedProfile.data),
    });
  };

  return (
    <form onSubmit={handleSubmit(submitEmployee)} className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold">Employee Details</h2>

        <p className="mt-1 text-sm text-gray-500">
          Enter the employee-specific information.
        </p>
      </div>
      <p className="rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">
        Sending this form creates an employee invitation, not an active account.
        The employee will verify their email and choose their own password; the
        account remains inactive until setup and activation complete.
      </p>

      <div className="grid gap-4 md:grid-cols-2">
        {/* Designation */}
        <div>
          <label className="mb-1 block text-sm font-medium">Designation</label>

          <input
            {...register("designation", {
              required: "Designation is required",
              minLength: {
                value: 2,
                message: "Designation must be at least 2 characters",
              },
            })}
            className="w-full rounded-md border px-3 py-2"
            placeholder="ATM Service Technician"
          />

          {errors.designation && (
            <p className="mt-1 text-sm text-red-500">
              {errors.designation.message}
            </p>
          )}
        </div>

        {/* Department */}
        <div>
          <label className="mb-1 block text-sm font-medium">Department</label>

          <input
            {...register("department", {
              required: "Department is required",
              minLength: {
                value: 2,
                message: "Department must be at least 2 characters",
              },
            })}
            className="w-full rounded-md border px-3 py-2"
            placeholder="Field Operations"
          />

          {errors.department && (
            <p className="mt-1 text-sm text-red-500">
              {errors.department.message}
            </p>
          )}
        </div>
        {/* Regions */}
        <div className="space-y-2">
          <label className="text-sm font-medium">Regions</label>

          <div className="rounded-md border">
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-sm">
                <span>
                  {watch("regionIds").length === 0
                    ? "Select regions"
                    : `${watch("regionIds").length} region(s) selected`}
                </span>

                <span className="text-gray-400 group-open:rotate-180">▾</span>
              </summary>

              <div className="max-h-48 overflow-y-auto border-t p-2">
                {isRegionsLoading ? (
                  <p className="px-2 py-2 text-sm text-gray-500">
                    Loading regions...
                  </p>
                ) : regions.length === 0 ? (
                  <p className="px-2 py-2 text-sm text-gray-500">
                    No active regions found
                  </p>
                ) : (
                  regions.map((region) => {
                    const selected = selectedRegionIds.includes(region._id);

                    return (
                      <label
                        key={region._id}
                        className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-gray-100"
                      >
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={(e) => {
                            updateRegionSelection(
                              region._id,
                              e.target.checked,
                            );
                          }}
                        />

                        <span>{region.name}</span>

                        {region.code && (
                          <span className="text-xs text-gray-400">
                            ({region.code})
                          </span>
                        )}
                      </label>
                    );
                  })
                )}
              </div>
            </details>
          </div>
          {districtsQuery.isError && (
            <p className="text-sm text-red-500" role="alert">
              Districts could not be loaded for the selected regions.{" "}
              <button
                type="button"
                className="underline"
                onClick={() => void districtsQuery.refetch()}
              >
                Retry
              </button>
            </p>
          )}
        </div>
        {/* District */}
        <div className="space-y-2">
          <label className="text-sm font-medium">Districts</label>

          <div className="rounded-md border">
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-sm">
                <span>
                  {selectedDistrictIds.length === 0
                    ? "Select districts"
                    : `${selectedDistrictIds.length} district(s) selected`}
                </span>

                <span className="text-gray-400 group-open:rotate-180">▾</span>
              </summary>

              <div className="max-h-48 overflow-y-auto border-t p-2">
                {selectedRegionIds.length === 0 ? (
                  <p className="px-2 py-2 text-sm text-gray-500">
                    Select a region first
                  </p>
                ) : isDistrictsLoading ? (
                  <p className="px-2 py-2 text-sm text-gray-500">
                    Loading districts...
                  </p>
                ) : districtsQuery.isError ? (
                  <p className="px-2 py-2 text-sm text-red-500" role="alert">
                    Districts could not be loaded. Use the retry control above.
                  </p>
                ) : districts.length === 0 ? (
                  <p className="px-2 py-2 text-sm text-gray-500">
                    No districts found for the selected regions
                  </p>
                ) : (
                  districts.map((district) => (
                    <label
                      key={district._id}
                      className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm hover:bg-gray-100"
                    >
                      <input
                        type="checkbox"
                        checked={selectedDistrictIds.includes(district._id)}
                        onChange={(event) => {
                          const nextDistrictIds = event.target.checked
                            ? [...new Set([...selectedDistrictIds, district._id])]
                            : selectedDistrictIds.filter(
                                (id) => id !== district._id,
                              );
                          setValue("districtIds", nextDistrictIds, {
                            shouldDirty: true,
                            shouldValidate: true,
                          });
                        }}
                      />
                      <span>{district.districtName}</span>
                    </label>
                  ))
                )}
              </div>
            </details>
          </div>
        </div>
        {/* assign atm */}
        <div className="space-y-2">
          <label className="text-sm font-medium">Assign ATMs</label>

          <div className="rounded-md border">
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-sm">
                <span>
                  {watch("assignedAtmIds").length === 0
                    ? "Select ATMs"
                    : `${watch("assignedAtmIds").length} ATM(s) selected`}
                </span>

                <span className="text-gray-400 group-open:rotate-180">▾</span>
              </summary>
              {filteredATMs.length > 0 && (
                <div className="flex justify-end border-t px-3 py-2">
                  <button
                    type="button"
                    className="text-sm font-medium text-blue-600 hover:text-blue-800"
                    onClick={() => {
                      const current = watch("assignedAtmIds");

                      const allSelected = filteredATMs.every((atm) =>
                        current.includes(atm._id),
                      );

                      setValue(
                        "assignedAtmIds",
                        allSelected
                          ? current.filter(
                              (id) =>
                                !filteredATMs.some((atm) => atm._id === id),
                            )
                          : [
                              ...current,
                              ...filteredATMs
                                .map((atm) => atm._id)
                                .filter((id) => !current.includes(id)),
                            ],
                      );
                    }}
                  >
                    {filteredATMs.every((atm) =>
                      watch("assignedAtmIds").includes(atm._id),
                    )
                      ? "Deselect All"
                      : "Select All"}{" "}
                  </button>
                </div>
              )}
              <div className="max-h-60 overflow-y-auto border-t p-2">
                {selectedDistrictIds.length === 0 ? (
                  <p className="px-2 py-2 text-sm text-gray-500">
                    Select a district first
                  </p>
                ) : isATMsLoading ? (
                  <p className="px-2 py-2 text-sm text-gray-500">
                    Loading ATMs...
                  </p>
                ) : filteredATMs.length === 0 ? (
                  <p className="px-2 py-2 text-sm text-gray-500">
                    No ATMs found
                  </p>
                ) : selectedDistrictIds.length === 0 ? (
                  <p className="px-3 py-2 text-sm text-gray-500">
                    Select a district first
                  </p>
                ) : filteredATMs.length === 0 ? (
                  <p className="px-3 py-2 text-sm text-gray-500">
                    No ATMs found for the selected district/region
                  </p>
                ) : (
                  filteredATMs.map((atm) => {
                    const selected = watch("assignedAtmIds").includes(atm._id);

                    return (
                      <label
                        key={atm._id}
                        className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-2 text-sm hover:bg-gray-100"
                      >
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={(e) => {
                            const current = watch("assignedAtmIds");

                            setValue(
                              "assignedAtmIds",
                              e.target.checked
                                ? [...current, atm._id]
                                : current.filter((id) => id !== atm._id),
                            );
                          }}
                        />

                        <div>
                          <div className="font-medium">
                            {getATMDisplayId(atm)}
                          </div>

                          <div className="text-xs text-gray-500">
                            {atm.locationName}
                          </div>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>
            </details>
          </div>
        </div>

        {/* Joining Date */}
        <SupervisorSelect
          id="employee-supervisor"
          value={watch("supervisorId") ?? ""}
          onChange={(supervisorId) =>
            setValue("supervisorId", supervisorId || null)
          }
        />

        {/* Joining Date */}
        <div>
          <label className="mb-1 block text-sm font-medium">Joining Date</label>

          <input
            type="date"
            {...register("joiningDate", {
              required: "Joining date is required",
              validate: (value) =>
                value ? true : "Please select a joining date",
            })}
            className="w-full rounded-md border px-3 py-2"
          />

          {errors.joiningDate && (
            <p className="mt-1 text-sm text-red-500">
              {errors.joiningDate.message}
            </p>
          )}
        </div>

        {/* Employment Type */}
        <div>
          <label className="mb-1 block text-sm font-medium">
            Employment Type
          </label>

          <select
            {...register("employmentType", {
              required: "Employment type is required",
            })}
            className="w-full rounded-md border px-3 py-2"
          >
            <option value="">Select employment type</option>
            <option value="full-time">Full-time</option>
            <option value="part-time">Part-time</option>
            <option value="contract">Contract</option>
          </select>

          {errors.employmentType && (
            <p className="mt-1 text-sm text-red-500">
              {errors.employmentType.message}
            </p>
          )}
        </div>

        {/* Salary */}
        <div>
          <label className="mb-1 block text-sm font-medium">Salary</label>

          <input
            type="number"
            {...register("salary", {
              setValueAs: (value) =>
                value === "" ? undefined : Number(value),
              min: {
                value: 0,
                message: "Salary cannot be negative",
              },
            })}
            className="w-full rounded-md border px-3 py-2"
            placeholder="22000"
          />

          {errors.salary && (
            <p className="mt-1 text-sm text-red-500">{errors.salary.message}</p>
          )}
        </div>
      </div>

      <section className="space-y-4">
        <h3 className="text-base font-semibold">Personal information</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="employee-date-of-birth" className="mb-1 block text-sm font-medium">
              Date of birth
            </label>
            <input
              id="employee-date-of-birth"
              type="date"
              {...register("profile.dateOfBirth")}
              className="w-full rounded-md border px-3 py-2"
            />
          </div>
          <div>
            <label htmlFor="employee-blood-group" className="mb-1 block text-sm font-medium">
              Blood group
            </label>
            <select
              id="employee-blood-group"
              {...register("profile.bloodGroup")}
              className="w-full rounded-md border bg-background px-3 py-2"
            >
              <option value="">Select blood group</option>
              {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((group) => (
                <option key={group} value={group}>{group}</option>
              ))}
            </select>
          </div>
        </div>
      </section>

      <section className="space-y-4">
        <h3 className="text-base font-semibold">Emergency and family contacts</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="employee-emergency-contact" className="mb-1 block text-sm font-medium">
              Emergency contact number
            </label>
            <input
              id="employee-emergency-contact"
              type="tel"
              {...register("profile.emergencyContactNumber")}
              className="w-full rounded-md border px-3 py-2"
            />
          </div>
          <div>
            <label htmlFor="employee-family-contact" className="mb-1 block text-sm font-medium">
              Family contact number
            </label>
            <input
              id="employee-family-contact"
              type="tel"
              {...register("profile.familyContactNumber")}
              className="w-full rounded-md border px-3 py-2"
            />
          </div>
        </div>
      </section>

      <section className="space-y-4">
        <h3 className="text-base font-semibold">Insurance details</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="employee-insurance-company" className="mb-1 block text-sm font-medium">
              Insurance company
            </label>
            <input
              id="employee-insurance-company"
              {...register("profile.insuranceCompany")}
              className="w-full rounded-md border px-3 py-2"
            />
          </div>
          <div>
            <label htmlFor="employee-policy-number" className="mb-1 block text-sm font-medium">
              Policy number
            </label>
            <input
              id="employee-policy-number"
              {...register("profile.policyNumber")}
              className="w-full rounded-md border px-3 py-2"
            />
          </div>
          <div>
            <label htmlFor="employee-sum-insured" className="mb-1 block text-sm font-medium">
              Sum insured (INR)
            </label>
            <div className="flex items-center rounded-md border px-3">
              <span aria-hidden="true" className="text-muted-foreground">₹</span>
              <input
                id="employee-sum-insured"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                {...register("profile.sumInsured")}
                className="w-full border-0 bg-transparent px-2 py-2 outline-none"
              />
            </div>
          </div>
          <div>
            <label htmlFor="employee-premium-amount" className="mb-1 block text-sm font-medium">
              Premium amount (INR)
            </label>
            <div className="flex items-center rounded-md border px-3">
              <span aria-hidden="true" className="text-muted-foreground">₹</span>
              <input
                id="employee-premium-amount"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                {...register("profile.premiumAmount")}
                className="w-full border-0 bg-transparent px-2 py-2 outline-none"
              />
            </div>
          </div>
          <div>
            <label htmlFor="employee-policy-from" className="mb-1 block text-sm font-medium">
              Policy from date
            </label>
            <input
              id="employee-policy-from"
              type="date"
              {...register("profile.policyFromDate")}
              className="w-full rounded-md border px-3 py-2"
            />
          </div>
          <div>
            <label htmlFor="employee-policy-to" className="mb-1 block text-sm font-medium">
              Policy to date
            </label>
            <input
              id="employee-policy-to"
              type="date"
              {...register("profile.policyToDate")}
              className="w-full rounded-md border px-3 py-2"
            />
          </div>
          <div>
            <label htmlFor="employee-policy-last-date" className="mb-1 block text-sm font-medium">
              Policy last date
            </label>
            <input
              id="employee-policy-last-date"
              type="date"
              {...register("profile.policyLastDate")}
              className="w-full rounded-md border px-3 py-2"
            />
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="text-base font-semibold">Profile photo</h3>
        <p className="text-xs text-muted-foreground">
          The account invitation cannot upload a profile photo. The photo can be
          added after the Employee account is created and active.
        </p>
        <EmployeeProfilePhotoInput
          name={employeeName}
          photo={profilePhoto}
          onPhotoChange={(photo) =>
            setValue("profilePhoto", photo, { shouldDirty: true })
          }
          disabled={isCreating || isSubmitting}
        />
      </section>

      {profileValidationError && (
        <p className="text-sm text-destructive" role="alert">
          {profileValidationError}
        </p>
      )}

      <div className="flex justify-between">
        <button
          type="button"
          onClick={onBack}
          disabled={isSubmitting}
          className="rounded-md border px-5 py-2 text-sm font-medium hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Back
        </button>

        <button
          type="submit"
          disabled={isSubmitting || isCreating}
          className="rounded-md bg-black px-5 py-2 text-sm font-medium text-white hover:bg-gray-800"
        >
          {isSubmitting || isCreating ? "Sending invitation…" : "Send Employee invitation"}
        </button>
      </div>
    </form>
  );
}
