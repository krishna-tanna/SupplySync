import { z } from 'zod';
import { MeasurementUnit } from '../types';

export const productListingSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(3, 'Product / material name must be at least 3 characters.'),
    availableQuantity: z
      .string()
      .trim()
      .min(1, 'Available quantity is required.')
      .refine((v) => !Number.isNaN(Number(v)) && Number.isFinite(Number(v)), {
        message: 'Available quantity must be a valid number.',
      })
      .refine((v) => Number(v) > 0, {
        message: 'Available quantity must be greater than zero.',
      }),
    unit: z.string().trim().min(1, 'Measurement unit is required.'),
    moq: z
      .string()
      .trim()
      .min(1, 'Minimum Order Quantity (MOQ) is required.')
      .refine((v) => !Number.isNaN(Number(v)) && Number.isFinite(Number(v)), {
        message: 'MOQ must be a valid number.',
      })
      .refine((v) => Number(v) > 0, {
        message: 'MOQ must be greater than zero.',
      }),
    dispatchTimeDays: z
      .string()
      .trim()
      .min(1, 'Dispatch time in days is required.')
      .refine((v) => /^\d+$/.test(v), {
        message: 'Dispatch time must be a whole number of days.',
      })
      .refine((v) => parseInt(v, 10) > 0, {
        message: 'Dispatch time must be at least 1 day.',
      }),
    pricePerUnit: z
      .string()
      .trim()
      .min(1, 'Price per unit is required for marketplace listings.')
      .refine((v) => !Number.isNaN(Number(v)) && Number.isFinite(Number(v)), {
        message: 'Price must be a valid number.',
      })
      .refine((v) => Number(v) >= 0, {
        message: 'Price cannot be negative.',
      })
      .refine((v) => Number(v) > 0, {
        message: 'Commercial listing price must be greater than zero.',
      }),
    description: z.string().trim().optional(),
    additionalInfo: z.string().trim().optional(),
  })
  .superRefine((data, ctx) => {
    const qty = Number(data.availableQuantity);
    const moq = Number(data.moq);
    if (!Number.isNaN(qty) && !Number.isNaN(moq) && qty > 0 && moq > qty) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['moq'],
        message: `MOQ (${moq} ${data.unit}) cannot exceed available quantity (${qty} ${data.unit}).`,
      });
    }
  });

export interface ListingFormValues {
  name: string;
  availableQuantity: string;
  unit: MeasurementUnit;
  moq: string;
  dispatchTimeDays: string;
  pricePerUnit: string;
  description?: string;
  additionalInfo?: string;
}

export function validateListingForm(
  values: ListingFormValues
): Partial<Record<keyof ListingFormValues, string>> {
  const result = productListingSchema.safeParse(values);
  if (result.success) return {};
  const errors: Partial<Record<keyof ListingFormValues, string>> = {};
  for (const issue of result.error.issues) {
    const key = issue.path[0] as keyof ListingFormValues | undefined;
    if (key && !errors[key]) {
      errors[key] = issue.message;
    }
  }
  return errors;
}

export const registrationPersonalSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Enter your full name (min 2 characters).'),
    email: z.string().trim().email('Enter a valid email address.'),
    mobile: z
      .string()
      .trim()
      .regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number.'),
    password: z
      .string()
      .min(6, 'Password must be at least 6 characters long.'),
    confirmPassword: z.string().min(1, 'Please confirm your password.'),
  })
  .superRefine((val, ctx) => {
    if (val.password !== val.confirmPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['confirmPassword'],
        message: 'Passwords do not match.',
      });
    }
  });

export const registrationBusinessSchema = z.object({
  businessName: z.string().trim().min(2, 'Business name is required.'),
  address: z.string().trim().min(5, 'Enter full business address.'),
  country: z.string().trim().min(2, 'Country is required.'),
  state: z.string().trim().min(2, 'State is required.'),
  city: z.string().trim().min(2, 'City is required.'),
  postalCode: z
    .string()
    .trim()
    .regex(/^\d{5,6}$/, 'Enter a valid 5 or 6-digit postal code.'),
  description: z
    .string()
    .trim()
    .min(10, 'Add a brief business description (min 10 characters).'),
});

export function validateEmailOrMobile(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return 'Email or registered mobile number is required.';
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
  const isMobile = /^[+]?\d{10,12}$/.test(trimmed.replace(/\s|-/g, ''));
  if (!isEmail && !isMobile) {
    return 'Enter a valid email address or 10-digit mobile number.';
  }
  return null;
}

export function validatePositiveWholeNumber(val: string, fieldLabel: string): string | null {
  const trimmed = val.trim();
  if (!trimmed) return `${fieldLabel} is required.`;
  if (!/^\d+$/.test(trimmed) || parseInt(trimmed, 10) <= 0) {
    return `${fieldLabel} must be a whole number greater than zero.`;
  }
  return null;
}

export function validatePositiveNumber(val: string, fieldLabel: string): string | null {
  const trimmed = val.trim();
  if (!trimmed) return `${fieldLabel} is required.`;
  const num = Number(trimmed);
  if (Number.isNaN(num) || !Number.isFinite(num) || num <= 0) {
    return `${fieldLabel} must be a valid number greater than zero.`;
  }
  return null;
}
