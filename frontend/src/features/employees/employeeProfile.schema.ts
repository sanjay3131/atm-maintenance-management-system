import { z } from "zod";
import type {
  EmployeeBloodGroup,
  EmployeeInsuranceDetails,
  EmployeePersonalDetails,
} from "@/services/employee.service";

const bloodGroups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;

export interface EmployeeProfileFormValues {
  dateOfBirth: string;
  bloodGroup: EmployeeBloodGroup | "";
  emergencyContactNumber: string;
  familyContactNumber: string;
  insuranceCompany: string;
  policyNumber: string;
  sumInsured: string;
  premiumAmount: string;
  policyFromDate: string;
  policyToDate: string;
  policyLastDate: string;
}

export const EMPTY_EMPLOYEE_PROFILE: EmployeeProfileFormValues = {
  dateOfBirth: "",
  bloodGroup: "",
  emergencyContactNumber: "",
  familyContactNumber: "",
  insuranceCompany: "",
  policyNumber: "",
  sumInsured: "",
  premiumAmount: "",
  policyFromDate: "",
  policyToDate: "",
  policyLastDate: "",
};

const calendarDate = z.string().refine((value) => {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Enter a valid date");

const nonNegativeAmount = z.string().refine((value) => {
  if (!value) return true;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0;
}, "Amount must be zero or greater");

export const employeeProfileFormSchema = z
  .object({
    dateOfBirth: calendarDate,
    bloodGroup: z.union([z.literal(""), z.enum(bloodGroups)]),
    emergencyContactNumber: z.string().max(32),
    familyContactNumber: z.string().max(32),
    insuranceCompany: z.string().max(150),
    policyNumber: z.string().max(100),
    sumInsured: nonNegativeAmount,
    premiumAmount: nonNegativeAmount,
    policyFromDate: calendarDate,
    policyToDate: calendarDate,
    policyLastDate: calendarDate,
  })
  .superRefine((values, context) => {
    if (values.dateOfBirth) {
      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());
      if (values.dateOfBirth > today) {
        context.addIssue({
          code: "custom",
          path: ["dateOfBirth"],
          message: "Date of birth cannot be in the future",
        });
      }
    }

    if (
      values.policyFromDate &&
      values.policyToDate &&
      values.policyToDate < values.policyFromDate
    ) {
      context.addIssue({
        code: "custom",
        path: ["policyToDate"],
        message: "Policy to date cannot be earlier than policy from date",
      });
    }
  });

export function employeeProfilePayload(
  values: EmployeeProfileFormValues,
  clearEmpty = false,
) {
  const text = (value: string) => value.trim() || (clearEmpty ? null : undefined);
  const date = (value: string) => value || (clearEmpty ? null : undefined);
  const amount = (value: string) =>
    value.trim() ? Number(value) : clearEmpty ? null : undefined;

  const personalDetails: EmployeePersonalDetails = {
    dateOfBirth: date(values.dateOfBirth),
    bloodGroup: values.bloodGroup || (clearEmpty ? null : undefined),
    emergencyContactNumber: text(values.emergencyContactNumber),
    familyContactNumber: text(values.familyContactNumber),
  };
  const insuranceDetails: EmployeeInsuranceDetails = {
    insuranceCompany: text(values.insuranceCompany),
    policyNumber: text(values.policyNumber),
    sumInsured: amount(values.sumInsured),
    premiumAmount: amount(values.premiumAmount),
    policyFromDate: date(values.policyFromDate),
    policyToDate: date(values.policyToDate),
    policyLastDate: date(values.policyLastDate),
  };

  return {
    personalDetails:
      Object.values(personalDetails).some((value) => value !== undefined)
        ? personalDetails
        : undefined,
    insuranceDetails:
      Object.values(insuranceDetails).some((value) => value !== undefined)
        ? insuranceDetails
        : undefined,
  };
}

export function getEmployeeProfileFormValues(
  personalDetails?: EmployeePersonalDetails | null,
  insuranceDetails?: EmployeeInsuranceDetails | null,
): EmployeeProfileFormValues {
  const dateInput = (value?: string | null) => {
    if (!value) return "";
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString().slice(0, 10);
  };

  return {
    dateOfBirth: dateInput(personalDetails?.dateOfBirth),
    bloodGroup: personalDetails?.bloodGroup ?? "",
    emergencyContactNumber: personalDetails?.emergencyContactNumber ?? "",
    familyContactNumber: personalDetails?.familyContactNumber ?? "",
    insuranceCompany: insuranceDetails?.insuranceCompany ?? "",
    policyNumber: insuranceDetails?.policyNumber ?? "",
    sumInsured:
      insuranceDetails?.sumInsured == null ? "" : String(insuranceDetails.sumInsured),
    premiumAmount:
      insuranceDetails?.premiumAmount == null
        ? ""
        : String(insuranceDetails.premiumAmount),
    policyFromDate: dateInput(insuranceDetails?.policyFromDate),
    policyToDate: dateInput(insuranceDetails?.policyToDate),
    policyLastDate: dateInput(insuranceDetails?.policyLastDate),
  };
}
