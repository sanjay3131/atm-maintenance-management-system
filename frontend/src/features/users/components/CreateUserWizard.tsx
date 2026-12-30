import { useState } from "react";
import { useBanks } from "@/features/banks/hooks/useBanks";
import UserDetailsStep from "./UserDetailsStep";
import RoleSelectionStep from "./RoleSelectionStep";
import EmployeeDetailsStep from "./EmployeeDetailsStep";
import CustomerDetailsStep from "./CustomerDetailsStep";
import {
  useCreateSupervisor,
  useCreateCustomerWizard,
  useCreateUserWizard,
} from "../hooks/user.hooks";
import {
  createCustomerWizardPayload,
  getCustomerWizardSteps,
  prefillCustomerDetails,
  type CustomerEditedFields,
  type CustomerIdentityField,
} from "../utils/customerWizard";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { createEmployeeInvitation } from "@/features/users/services/user.service";

import type {
  UserRole,
  UserDetailsForm,
  EmployeeDetailsForm,
  CustomerDetailsForm,
} from "../types/user.types";
import {
  EMPTY_EMPLOYEE_PROFILE,
  employeeProfilePayload,
} from "@/features/employees/employeeProfile.schema";

const initialUserDetails: UserDetailsForm = {
  firstName: "",
  lastName: "",
  email: "",
  phoneNumber: "",
  password: "",
};

const initialEmployeeDetails: EmployeeDetailsForm = {
  designation: "",
  department: "",
  joiningDate: "",
  employmentType: "full-time",
  districtIds: [],
  assignedAtmIds: [],
  regionIds: [],
  supervisorId: null,
  salary: undefined,
  profile: EMPTY_EMPLOYEE_PROFILE,
  profilePhoto: null,
};

const initialCustomerDetails: CustomerDetailsForm = {
  customerName: "",
  customerEmail: "",
  customerPhone: "",
  bankName: "",
  atmIds: [],
  districtIds: [],
};

export default function CreateUserWizard({
  onClose,
  customerOnly = false,
  fixedRole,
}: {
  onClose?: () => void;
  customerOnly?: boolean;
  fixedRole?: "supervisor";
}) {
  const createUserMutation = useCreateUserWizard();
  const createCustomerMutation = useCreateCustomerWizard();
  const createSupervisorMutation = useCreateSupervisor();
  const [supervisorPassword, setSupervisorPassword] = useState("");
  const { data: banks = [], isLoading: isBanksLoading, isError: isBanksError, refetch: refetchBanks } =
    useBanks({ isActive: true });
  const queryClient = useQueryClient();
  const handleCreateSuccess = () => {
    toast.success("User created successfully!");
    queryClient.invalidateQueries({ queryKey: ["employees"] });
    queryClient.invalidateQueries({ queryKey: ["employee-options"] });
    queryClient.invalidateQueries({ queryKey: ["customers"] });
    queryClient.invalidateQueries({ queryKey: ["users"] });
    setStep(1);
    setUserDetails(initialUserDetails);
    setRole("");
    setEmployeeDetails(initialEmployeeDetails);
    setCustomerDetails(initialCustomerDetails);
    setCustomerEditedFields({});

    onClose?.();
  };

  const handleCreateError = (error: Error) => {
    toast.error(error.message || "Failed to create user");
  };
  const [step, setStep] = useState(1);

  const [userDetails, setUserDetails] =
    useState<UserDetailsForm>(initialUserDetails);

  const [role, setRole] = useState<UserRole | "">("");

  const [employeeDetails, setEmployeeDetails] = useState<EmployeeDetailsForm>(
    initialEmployeeDetails,
  );

  const [customerDetails, setCustomerDetails] = useState<CustomerDetailsForm>(
    initialCustomerDetails,
  );
  const [customerEditedFields, setCustomerEditedFields] =
    useState<CustomerEditedFields>({});
  const [customerPassword, setCustomerPassword] = useState("");

  const handleUserDetailsNext = (data: UserDetailsForm) => {
    setUserDetails(data);
    if (fixedRole) {
      setRole(fixedRole);
      setStep(2);
      return;
    }
    if (customerOnly) {
      setCustomerDetails((current) =>
        prefillCustomerDetails(data, current, customerEditedFields),
      );
    }
    setStep(2);
  };

  const handleRoleNext = (selectedRole: UserRole) => {
    setRole(selectedRole);
    setStep(3);
  };

  const handleEmployeeSubmit = async (data: EmployeeDetailsForm) => {
    setEmployeeDetails(data);

    const { profile, profilePhoto: _profilePhoto, ...employeeFields } = data;
    const employee = {
      ...employeeFields,
      ...employeeProfilePayload(profile),
    };
    try {
      await createEmployeeInvitation({
        role: "employee",
        user: {
          firstName: userDetails.firstName.trim(),
          lastName: userDetails.lastName?.trim() ?? "",
          email: userDetails.email.trim().toLowerCase(),
          phoneNumber: userDetails.phoneNumber.trim(),
        },
        employee: employee as Record<string, unknown>,
      });
      queryClient.invalidateQueries({ queryKey: ["admin-management", "invitations"] });
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      toast.success(
        "Employee invitation sent. The recipient must verify their email and create their own password.",
      );
      setStep(1);
      setUserDetails(initialUserDetails);
      setRole("");
      setEmployeeDetails(initialEmployeeDetails);
      onClose?.();
    } catch (error) {
      handleCreateError(
        error instanceof Error ? error : new Error("Failed to create user"),
      );
    }
  };

  const handleCustomerSubmit = (data: CustomerDetailsForm) => {
    setCustomerDetails(data);

    if (customerOnly) {
      createCustomerMutation.mutate(
        createCustomerWizardPayload(userDetails, data),
        {
          onSuccess: handleCreateSuccess,
          onError: handleCreateError,
        },
      );
    } else {
      createUserMutation.mutate(
        {
          user: { ...userDetails, password: customerPassword },
          role: "customer",
          customer: data,
        },
        {
          onSuccess: handleCreateSuccess,
          onError: handleCreateError,
        },
      );
    }
  };

  const handleCustomerFieldChange = (
    field: CustomerIdentityField,
    value: string,
  ) => {
    setCustomerDetails((current) => ({ ...current, [field]: value }));
    setCustomerEditedFields((current) =>
      current[field] ? current : { ...current, [field]: true },
    );
  };

  const visibleSteps = fixedRole
    ? [1, 2]
    : getCustomerWizardSteps(customerOnly);

  return (
    <div className="relative mx-auto w-fit rounded-xl border bg-white p-6 shadow-sm">
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="absolute right-2 top-0 rounded-md px-2 py-1 text-sm font-bold text-gray-500  hover:bg-gray-100 hover:text-gray-900"
        >
          ✕
        </button>
      )}
      {/* Step indicator */}
      <div className="mb-8 flex items-center justify-between ">
        {visibleSteps.map((item, index) => (
          <div key={item} className="flex items-center ">
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-full text-sm font-semibold ${
                step >= item
                  ? "bg-black text-white"
                  : "bg-gray-200 text-gray-500"
              }`}
            >
              {item}
            </div>

            {index < visibleSteps.length - 1 && (
              <div
                className={`mx-2 h-1 w-24 ${
                  step > item ? "bg-black" : "bg-gray-200"
                }`}
              />
            )}
          </div>
        ))}
      </div>

      {/* Step 1 */}
      {step === 1 && (
        <UserDetailsStep
          defaultValues={userDetails}
          onNext={handleUserDetailsNext}
          hidePassword={!customerOnly && !fixedRole}
          {...(customerOnly
            ? {
                customerBank: {
                  value: customerDetails.bankName,
                  banks,
                  isLoading: isBanksLoading,
                  isError: isBanksError,
                  onChange: (value: string) => {
                    setCustomerDetails((current) => ({
                      ...current,
                      bankName: value,
                    }));
                  },
                  onRetry: () => void refetchBanks(),
                },
              }
            : {})}
        />
      )}

      {/* Step 2 */}
      {!customerOnly && !fixedRole && step === 2 && (
        <RoleSelectionStep
          value={role}
          onNext={handleRoleNext}
          onBack={() => setStep(1)}
        />
      )}

      {/* Step 3 - Employee */}
      {!customerOnly && step === 3 && role === "employee" && (
        <EmployeeDetailsStep
          defaultValues={employeeDetails}
          onSubmit={handleEmployeeSubmit}
          onBack={() => setStep(2)}
          employeeName={[userDetails.firstName, userDetails.lastName]
            .filter(Boolean)
            .join(" ")}
          isCreating={createUserMutation.isPending}
        />
      )}

      {/* Step 3 - Customer */}
      {((customerOnly && step === 2) ||
        (!customerOnly && step === 3 && role === "customer")) && (
        <CustomerDetailsStep
          defaultValues={customerDetails}
          onSubmit={handleCustomerSubmit}
          onBack={() => setStep(customerOnly ? 1 : 2)}
          onFieldChange={handleCustomerFieldChange}
          banks={banks}
          isBanksLoading={isBanksLoading}
          isBanksError={isBanksError}
          onRetryBanks={() => void refetchBanks()}
          {...(!customerOnly
            ? {
                password: customerPassword,
                onPasswordChange: setCustomerPassword,
              }
            : {})}
          isCreating={
            customerOnly
              ? createCustomerMutation.isPending
              : createUserMutation.isPending
          }
        />
      )}

      {/* Step 3 - Supervisor */}
      {!customerOnly &&
        step === (fixedRole ? 2 : 3) &&
        role === "supervisor" && (
        <div className="space-y-6">
          <div>
            <h2 className="text-xl font-semibold">Supervisor</h2>

            <p className="mt-1 text-sm text-gray-500">
              No additional supervisor details are required.
            </p>
            <label className="mt-4 block text-sm font-medium">
              Password
              <input
                type="password"
                value={supervisorPassword}
                onChange={(event) => setSupervisorPassword(event.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
                className="mt-1 h-10 w-full rounded-md border px-3"
                placeholder="At least 8 characters"
              />
            </label>
          </div>

          <div className="flex justify-between">
            <button
              type="button"
              onClick={() => setStep(fixedRole ? 1 : 2)}
              className="rounded-md border px-5 py-2 text-sm font-medium hover:bg-gray-50"
            >
              Back
            </button>

            <button
              type="button"
              onClick={() => {
                if (fixedRole === "supervisor") {
                  createSupervisorMutation.mutate(
                    { ...userDetails, password: supervisorPassword },
                    {
                    onSuccess: handleCreateSuccess,
                    onError: handleCreateError,
                    },
                  );
                } else {
                  createUserMutation.mutate(
                    {
                      user: { ...userDetails, password: supervisorPassword },
                      role: "supervisor",
                    },
                    {
                      onSuccess: handleCreateSuccess,
                      onError: handleCreateError,
                    },
                  );
                }
              }}
              disabled={
                createSupervisorMutation.isPending ||
                createUserMutation.isPending ||
                supervisorPassword.length < 8
              }
              className="rounded-md bg-black px-5 py-2 text-sm font-medium text-white hover:bg-gray-800"
            >
              {createSupervisorMutation.isPending || createUserMutation.isPending
                ? "Creating..."
                : "Create Supervisor"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
