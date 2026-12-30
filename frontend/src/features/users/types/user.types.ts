import type { EmployeeProfileFormValues } from "@/features/employees/employeeProfile.schema";
import type {
  EmployeeInsuranceDetails,
  EmployeePersonalDetails,
} from "@/services/employee.service";

export type UserRole = "employee" | "supervisor" | "customer";

export type EmploymentType = "full-time" | "part-time" | "contract";

export interface UserDetailsForm {
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber: string;
  password?: string;
}

export interface EmployeeDetailsForm {
  designation: string;
  department: string;
  joiningDate: string;
  employmentType: EmploymentType;
  districtIds: string[];
  assignedAtmIds: string[];
  regionIds: string[];
  supervisorId: string | null;
  salary?: number;
  profile: EmployeeProfileFormValues;
  profilePhoto: File | null;
  personalDetails?: EmployeePersonalDetails | null;
  insuranceDetails?: EmployeeInsuranceDetails | null;
}

export type EmployeeWizardPayload = Omit<
  EmployeeDetailsForm,
  "profile" | "profilePhoto"
>;

export interface CustomerDetailsForm {
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  bankName: string;
  atmIds: string[];
  districtIds: string[];
}

export interface CreateUserFormData {
  user: UserDetailsForm;
  role: UserRole | "";
  employee?: EmployeeWizardPayload;
  customer?: CustomerDetailsForm;
}
