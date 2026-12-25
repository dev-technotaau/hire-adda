export type Role = 'CANDIDATE' | 'EMPLOYER' | 'ADMIN' | 'SUPER_ADMIN';

export interface User {
  id: string;
  email: string;
  role: Role;
  firstName: string | null;
  lastName: string | null;
  avatar: string | null;
  mobileNumber: string | null;
  isMobileVerified: boolean;
  isWhatsappVerified: boolean;
  whatsappNumber?: string | null;
  isActive: boolean;
  isSuspended: boolean;
  isEmailVerified: boolean;
  mfaEnabled: boolean;
  lastLoginAt: string | null;
  lastActiveAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** When they asked for the account to be deleted: every dashboard page offers to keep it */
  deletionRequestedAt?: string | null;
  /** Included in login + getMe responses for immediate header display */
  companyProfile?: { logo: string | null; coverImage: string | null; companyName: string } | null;
}

/** GET /auth/me/deletion (backend account-deletion/request.ts deletionOverview) */
export interface AccountDeletion {
  /** When they asked, or null */
  requestedAt: string | null;
  /** When it is deleted: the date set, or the one asking now would set */
  deletesAt: string;
  /** Why they can't ask yet, in words, or null */
  blocked: string | null;
  /** An employer: jobs that close, and companies whose team they leave */
  openJobs: number;
  teams: string[];
  /** A company page made by us that they had claimed: it goes back to unclaimed */
  companyPageStays: boolean;
  /** A plan renews by itself: that stops */
  autopay: boolean;
}

/** "Download my data" as it stands (backend services/account-export/requests.ts) */
export interface DataExportState {
  /** NONE: never asked for, or the last one is gone */
  status: 'NONE' | 'PREPARING' | 'READY' | 'FAILED';
  id: string | null;
  requestedAt: string | null;
  readyAt: string | null;
  /** Until when it can be downloaded */
  availableUntil: string | null;
  fileSize: number | null;
}

export interface LoginRequest {
  /**
   * One of these (5 Dec 2026): the email, or a verified mobile number with
   * its country code (candidates and employers; the staff portal sends email)
   */
  email?: string;
  mobileNumber?: string;
  password: string;
  mfaCode?: string;
  /**
   * A sign-in waiting for a code brings it (6 Dec 2026): the one texted to the
   * number it signs in with while that isn't verified, or the one emailed while
   * the email isn't confirmed. With `signInStep` from the answer that asked for
   * it, in place of a new CAPTCHA; with no code, a new one is sent
   */
  mobileCode?: string;
  emailCode?: string;
  signInStep?: string;
  rememberMe?: boolean;
  trustDevice?: boolean;
  trustDeviceToken?: string;
}

export interface RegisterRequest {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  role: 'CANDIDATE' | 'EMPLOYER';
  mobileNumber?: string;
  companyName?: string;
  /**
   * Company integrity (employers): what the person chose when their company
   * matched one already on Hire Adda. NEW: register it (acknowledging the
   * verified companies it resembles); JOIN: ask to join `joinCompanyId`.
   */
  companyIntent?: 'NEW' | 'JOIN';
  joinCompanyId?: string;
  joinMessage?: string;
  /** Their job title at that company, shown with the request */
  joinTitle?: string;
  /**
   * Signing up from a team invitation (employers): the account has no
   * company of its own and joins the inviting company's team once its
   * email is confirmed.
   */
  inviteToken?: string;
  identityAcknowledged?: string[];
  /** Unclaimed pages the person says are their company */
  linkUnclaimedIds?: string[];
}

export interface AuthResponse {
  user: User;
  accessToken: string;
  refreshToken: string;
  requireMfa?: boolean;
  /** Passkey sign-in with MFA on: send back with the code to finish signing in. */
  mfaToken?: string;
  trustedDeviceToken?: string;
}

export interface RegisterResponse {
  user: { id: string; email: string; role: Role };
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

/** One of these: the code goes by email, or by text to a verified mobile number */
export type ForgotPasswordRequest = { email: string } | { mobileNumber: string };

export interface ResetPasswordRequest {
  /** A link's token, or the code */
  token: string;
  /** Whose code it is (one of these). A link's token doesn't need either */
  email?: string;
  mobileNumber?: string;
  password: string;
  confirmPassword: string;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

/**
 * The code (`token`), always with whose it is: their email, or the account
 * (the email's button has it). The API refuses a code alone.
 */
export type VerifyEmailRequest = { token: string } & ({ email: string } | { account: string });

export interface VerifyMobileRequest {
  mobileNumber: string;
  otp: string;
}

export interface MfaSetupResponse {
  secret: string;
  qrCodeUrl: string;
}

export interface MfaVerifyRequest {
  token: string;
  password: string;
}

/**
 * How a signed-in user confirms it's them before revoking their other sessions,
 * or adding or changing their mobile number.
 */
export type ReauthMethod = 'password' | 'mfa' | 'email';

export interface ReauthProof {
  password?: string;
  mfaCode?: string;
  emailCode?: string;
}

/**
 * What the dashboard banner asks for, one step at a time (backend
 * services/contact-reminders.ts): the mobile number to add or verify, then
 * WhatsApp to switch on (not after an opt-out).
 */
export interface ContactReminders {
  mobile: 'add' | 'verify' | null;
  whatsapp: 'verify' | null;
}

export interface Session {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  lastSeenAt: string;
  isActive: boolean;
  createdAt: string;
  // Computed client-side
  isCurrent?: boolean;
  deviceInfo?: string | null;
  lastActive?: string;
}
