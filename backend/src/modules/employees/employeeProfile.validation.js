import { z } from "zod";
import {
  isValidDateOnly,
  toAsiaKolkataDateKey,
} from "./employeeDates.js";

const dateOnlySchema = z.preprocess(
  (value) => {
    if (value === undefined || value === null || value instanceof Date) {
      return value;
    }
    return isValidDateOnly(value)
      ? new Date(`${value}T00:00:00.000Z`)
      : new Date(Number.NaN);
  },
  z.date().nullable().optional(),
);

const optionalText = (maximum) =>
  z.string().trim().max(maximum).nullable().optional();

export const personalDetailsSchema = z
  .object({
    dateOfBirth: dateOnlySchema,
    bloodGroup: z
      .enum(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"])
      .nullable()
      .optional(),
    emergencyContactNumber: optionalText(32),
    familyContactNumber: optionalText(32),
  })
  .strict()
  .nullable()
  .optional()
  .superRefine((details, context) => {
    if (!details?.dateOfBirth) return;

    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    if (
      toAsiaKolkataDateKey(details.dateOfBirth) > today
    ) {
      context.addIssue({
        code: "custom",
        path: ["dateOfBirth"],
        message: "Date of birth cannot be in the future",
      });
    }
  });

export const insuranceDetailsSchema = z
  .object({
    insuranceCompany: optionalText(150),
    policyNumber: optionalText(100),
    sumInsured: z.number().nonnegative().nullable().optional(),
    premiumAmount: z.number().nonnegative().nullable().optional(),
    policyFromDate: dateOnlySchema,
    policyToDate: dateOnlySchema,
    policyLastDate: dateOnlySchema,
  })
  .strict()
  .nullable()
  .optional()
  .superRefine((details, context) => {
    if (
      details?.policyFromDate &&
      details.policyToDate &&
      toAsiaKolkataDateKey(details.policyToDate) <
        toAsiaKolkataDateKey(details.policyFromDate)
    ) {
      context.addIssue({
        code: "custom",
        path: ["policyToDate"],
        message: "Policy to date cannot be earlier than policy from date",
      });
    }
  });
