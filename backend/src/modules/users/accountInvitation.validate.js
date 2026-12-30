import { z } from "zod";
import { employeeSchema } from "./user-wizard.validate.js";

const objectIdSchema = z.string().regex(/^[a-fA-F0-9]{24}$/, "Invalid ID");
const opaqueTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/, "Invalid token");

const accountDetailsSchema = z
  .object({
    firstName: z.string().trim().min(2, "First name is required"),
    lastName: z.string().trim().optional().default(""),
    email: z.string().trim().email("Invalid email").toLowerCase(),
    phoneNumber: z
      .string()
      .trim()
      .regex(/^[0-9+\-()\s]{10,20}$/, "Invalid phone number"),
  })
  .strict();

export const createInvitationSchema = z
  .object({
    role: z.enum(["admin", "employee"]),
    user: accountDetailsSchema,
    employee: employeeSchema.optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.role === "employee" && !value.employee) {
      context.addIssue({
        code: "custom",
        path: ["employee"],
        message: "Employee details are required",
      });
    }
    if (value.role === "admin" && value.employee) {
      context.addIssue({
        code: "custom",
        path: ["employee"],
        message: "Admin invitations cannot include employee details",
      });
    }
  });

export const invitationIdParamsSchema = z
  .object({ id: objectIdSchema })
  .strict();

export const invitationListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict()
  .superRefine(({ page, limit }, context) => {
    if (!Number.isSafeInteger((page - 1) * limit)) {
      context.addIssue({
        code: "custom",
        path: ["page"],
        message: "Page offset is outside the supported range",
      });
    }
  });

export const invitationTokenSchema = z
  .object({ token: opaqueTokenSchema })
  .strict();

export const verifyInvitationOtpSchema = z
  .object({
    token: opaqueTokenSchema,
    code: z.string().regex(/^\d{6}$/, "Enter the six-digit verification code"),
  })
  .strict();

export const completeAccountSetupSchema = z
  .object({
    authorization: opaqueTokenSchema,
    password: z.string().min(8, "Password must be at least 8 characters"),
    confirmPassword: z.string(),
  })
  .strict()
  .refine((value) => value.password === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });
