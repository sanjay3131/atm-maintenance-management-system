import { z } from "zod";

export const adminInvitationSchema = z.object({
  firstName: z.string().trim().min(2, "Enter at least 2 characters."),
  lastName: z
    .string()
    .trim()
    .optional()
    .transform((value) => value ?? ""),
  email: z.string().trim().email("Enter a valid email address.").toLowerCase(),
  phoneNumber: z
    .string()
    .trim()
    .regex(/^[0-9+\-()\s]{10,20}$/, "Enter a valid phone number."),
});

export type AdminInvitationFormValues = z.input<typeof adminInvitationSchema>;
export type ValidAdminInvitation = z.output<typeof adminInvitationSchema>;
