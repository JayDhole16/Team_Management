import {
  CompanyNameSchema,
  EmailSchema,
  PASSWORD_PROBLEM_MESSAGES,
  PersonNameSchema,
  PhoneSchema,
  checkPassword,
  type ClientRegisterBody,
} from '@lk/shared';

// Phase 19: the client's registration form (pure, unit-tested). Kept in memory only.

export interface ClientDetails {
  name: string;
  companyName: string;
  email: string;
  phone: string;
  password: string;
  passwordConfirm: string;
}

export const emptyClientDetails: ClientDetails = {
  name: '',
  companyName: '',
  email: '',
  phone: '',
  password: '',
  passwordConfirm: '',
};

export type ClientDetailErrors = Partial<Record<keyof ClientDetails, string>>;

/** The same rules the server applies. Company and phone are optional. */
export function validateClientDetails(d: ClientDetails): ClientDetailErrors {
  const errors: ClientDetailErrors = {};
  if (!PersonNameSchema.safeParse(d.name).success)
    errors.name = 'Enter your full name (2 to 80 characters).';
  if (d.companyName.trim() && !CompanyNameSchema.safeParse(d.companyName).success)
    errors.companyName = 'Enter the company name (up to 120 characters).';
  if (!EmailSchema.safeParse(d.email).success) errors.email = 'Enter a valid email address.';
  if (d.phone.trim() && !PhoneSchema.safeParse(d.phone).success)
    errors.phone = 'Enter a valid phone number.';
  const problem = checkPassword(d.password, d.email.trim().toLowerCase());
  if (problem) errors.password = PASSWORD_PROBLEM_MESSAGES[problem];
  else if (d.password !== d.passwordConfirm)
    errors.passwordConfirm = 'The two passwords do not match.';
  return errors;
}

/** The body for POST /register/client; empty optional fields are left out. */
export function clientRegisterBody(
  token: string,
  d: ClientDetails,
  termsVersion: string,
): ClientRegisterBody {
  return {
    token,
    name: d.name.trim(),
    ...(d.companyName.trim() ? { companyName: d.companyName.trim() } : {}),
    email: d.email.trim().toLowerCase(),
    password: d.password,
    ...(d.phone.trim() ? { phone: d.phone.trim() } : {}),
    termsAccepted: true,
    termsVersion,
  };
}
