import { z } from "zod";

const objectId = z.string().regex(/^[a-fA-F0-9]{24}$/, "Invalid user ID");
const completionAuthorization = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/, "Invalid password reset authorization");

export const resetTargetParamsSchema = z.object({ id: objectId }).strict();

export const passwordResetRequestParamsSchema = z
  .object({ id: objectId, requestId: objectId })
  .strict();

export const passwordResetRequestSchema = z
  .object({
    email: z.string().trim().email("Invalid email").toLowerCase(),
  })
  .strict();

export const passwordResetOtpSchema = z
  .object({
    email: z.string().trim().email("Invalid email").toLowerCase(),
    code: z.string().regex(/^\d{6}$/, "Enter the six-digit verification code"),
  })
  .strict();

export const passwordResetCompletionSchema = z
  .object({
    completionAuthorization,
    password: z.string().min(8, "Password must be at least 8 characters"),
    confirmPassword: z.string(),
  })
  .strict()
  .refine((value) => value.password === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });
