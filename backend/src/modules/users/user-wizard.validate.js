import { z } from "zod";
import {
  coerceJoiningDateSchema,
  effectiveExitDateSchema,
  isExitDateOnOrAfterJoiningDate,
} from "../employees/employeeDates.js";
import {
  insuranceDetailsSchema,
  personalDetailsSchema,
} from "../employees/employeeProfile.validation.js";

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid ID");

const userSchema = z.object({
  firstName: z.string().trim().min(2, "First name is required"),

  lastName: z.string().trim().optional(),

  email: z.string().trim().email("Invalid email"),

  password: z.string().min(8, "Password must be at least 8 characters"),

  phoneNumber: z.string().trim().min(10, "Phone number is required"),
});

export const employeeSchema = z.object({
  designation: z.string().trim().min(2, "Designation is required"),

  department: z.string().trim().min(2, "Department is required"),

  joiningDate: coerceJoiningDateSchema,

  effectiveExitDate: effectiveExitDateSchema,

  employmentType: z.enum(["full-time", "part-time", "contract"]),

  districtIds: z.array(objectIdSchema).default([]),

  assignedAtmIds: z.array(objectIdSchema).default([]),

  regionIds: z.array(objectIdSchema).default([]),

  supervisorId: objectIdSchema.nullable().optional(),

  salary: z.number().nonnegative().optional(),
  personalDetails: personalDetailsSchema,
  insuranceDetails: insuranceDetailsSchema,
}).superRefine((values, context) => {
  if (
    values.effectiveExitDate &&
    !isExitDateOnOrAfterJoiningDate(
      values.joiningDate,
      values.effectiveExitDate,
    )
  ) {
    context.addIssue({
      code: "custom",
      path: ["effectiveExitDate"],
      message: "effectiveExitDate must be on or after joiningDate",
    });
  }
});

const customerSchema = z.object({
  customerName: z.string().trim().min(2, "Customer name is required"),

  customerEmail: z.string().trim().email("Invalid customer email"),

  customerPhone: z.string().trim().min(10, "Customer phone is required"),

  bankName: z.string().trim().optional(),

  districtIds: z.array(objectIdSchema).default([]),
});

export const createUserWizardSchema = z
  .object({
    user: userSchema,

    role: z.enum(["employee", "supervisor", "customer"]),

    employee: employeeSchema.optional(),

    customer: customerSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (data.role === "employee" && !data.employee) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["employee"],
        message: "Employee details are required",
      });
    }

    if (data.role === "customer" && !data.customer) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["customer"],
        message: "Customer details are required",
      });
    }
  });

export const createCustomerUserWizardSchema = z.object({
  user: userSchema,
  customer: customerSchema,
});
