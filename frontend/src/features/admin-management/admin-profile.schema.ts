import { z } from "zod";

export const adminProfileSchema = z.object({
  firstName: z.string().trim().min(2, "Enter at least 2 characters."),
  lastName: z.string().trim().optional().transform((value) => value ?? ""),
  phoneNumber: z
    .string()
    .trim()
    .regex(/^[0-9+\-()\s]{8,20}$/, "Enter a valid phone number."),
});

export type AdminProfileFormValues = z.input<typeof adminProfileSchema>;
export type ValidAdminProfile = z.output<typeof adminProfileSchema>;
