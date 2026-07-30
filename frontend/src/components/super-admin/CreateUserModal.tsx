'use client';

/**
 * CreateUserModal — the account-creation form for the super-admin panel.
 *
 * Both `/super-admin/users` (candidate / employer / admin) and
 * `/super-admin/admins` (admin only) render this, so an operator-created account
 * goes through exactly one form regardless of entry point.
 *
 * Why it exists: both surfaces previously used ad-hoc `useState` forms whose only
 * validation was "field is non-empty". That meant a password rejected at
 * `/auth/register` — no uppercase, no digit, no symbol — was accepted here, the
 * mobile number could not be entered at all, and the password field had no
 * reveal toggle or strength feedback. This form reuses the same pieces
 * self-registration uses:
 *
 *   · `createAdminCreatedUserSchema(passwordRules)` — the same `nameSchema` /
 *     `emailSchema` / `createPasswordSchema` / `phoneSchema` primitives, with
 *     the rules fetched from the backend security config so the client and
 *     server agree on the policy.
 *   · `PhoneInput` — the sitewide country-code picker, emitting E.164.
 *   · `PasswordStrength` — the same meter shown during registration.
 *   · Eye / EyeOff reveal toggles on both password fields.
 *
 * The backend enforces the same policy independently in
 * `superAdminService.createAdmin/createUser`, so this is convenience, not the
 * security boundary.
 */

import { useCallback, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { Eye, EyeOff, Lock, Mail, User } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import PhoneInput from '@/components/ui/PhoneInput';
import Tooltip from '@/components/ui/Tooltip';
import PasswordStrength from '@/components/auth/PasswordStrength';
import { showToast } from '@/components/ui/Toast';
import { adminService } from '@/services/admin.service';
import { usePasswordRules } from '@/hooks/use-security-config';
import { createAdminCreatedUserSchema } from '@/validators/auth';
import type { ApiError } from '@/types/api';
import type { CreateUserRequest } from '@/types/admin';

type FormValues = {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  confirmPassword: string;
  role?: 'CANDIDATE' | 'EMPLOYER' | 'ADMIN';
  mobileNumber?: string;
};

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** Fired after a successful create so the caller can refetch its list. */
  onCreated: () => void;
  /**
   * `user`  → POST /super-admin/users, role picker shown.
   * `admin` → POST /super-admin/admins, role fixed to ADMIN.
   */
  mode: 'user' | 'admin';
  /** Role choices for `user` mode. Ignored in `admin` mode. */
  roleOptions?: { value: string; label: string }[];
}

const DEFAULTS: FormValues = {
  firstName: '',
  lastName: '',
  email: '',
  password: '',
  confirmPassword: '',
  role: 'CANDIDATE',
  mobileNumber: '',
};

export default function CreateUserModal({
  isOpen,
  onClose,
  onCreated,
  mode,
  roleOptions = [],
}: Props) {
  const passwordRules = usePasswordRules();
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const {
    register,
    handleSubmit,
    control,
    setValue,
    reset,
    formState: { errors, isValid },
  } = useForm<FormValues>({
    // The schema is rebuilt when the backend rules load, so validation always
    // reflects the live policy rather than a hardcoded 8-character minimum.
    resolver: zodResolver(createAdminCreatedUserSchema(passwordRules)),
    mode: 'onChange',
    defaultValues: { ...DEFAULTS, role: mode === 'admin' ? 'ADMIN' : 'CANDIDATE' },
  });

  /* `useWatch` rather than `watch()`: the latter returns a fresh function each
     render, which makes the component uncompilable for React Compiler. Same
     values, memo-safe subscription. */
  const password = useWatch({ control, name: 'password' });
  const role = useWatch({ control, name: 'role' });
  const mobileNumber = useWatch({ control, name: 'mobileNumber' });

  /* Clearing on close is event-driven, not an effect: `setState` inside an
     effect trips react-hooks/set-state-in-effect, and there is a real close
     event to hang this on. Every close path — the backdrop, Escape, Cancel and a
     successful create — routes through `closeAndReset`, so the next open never
     shows the previous operator's input, and a password never lingers in a
     mounted field. */
  const closeAndReset = useCallback(() => {
    reset({ ...DEFAULTS, role: mode === 'admin' ? 'ADMIN' : 'CANDIDATE' });
    setShowPassword(false);
    setShowConfirm(false);
    onClose();
  }, [mode, onClose, reset]);

  const createMutation = useMutation({
    mutationFn: async (values: FormValues) => {
      const mobileNumber = values.mobileNumber?.trim() || undefined;
      if (mode === 'admin') {
        return adminService.createAdmin({
          email: values.email,
          firstName: values.firstName,
          lastName: values.lastName,
          password: values.password,
          mobileNumber,
        });
      }
      const payload: CreateUserRequest = {
        email: values.email,
        password: values.password,
        firstName: values.firstName,
        lastName: values.lastName,
        role: (values.role ?? 'CANDIDATE') as CreateUserRequest['role'],
        mobileNumber,
      };
      return adminService.createUser(payload);
    },
    onSuccess: (res) => {
      showToast.success(
        mode === 'admin' ? 'Admin created successfully' : 'User created successfully',
      );
      /* The backend returns `breachWarning` when the password appears in a known
         breach corpus. It does not block creation — same as registration — but
         the operator should know before handing the credentials over. */
      const warning = (res as unknown as { data?: { breachWarning?: string } } | undefined)?.data
        ?.breachWarning;
      if (warning) showToast.error(warning);
      onCreated();
      closeAndReset();
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(
        error.message || (mode === 'admin' ? 'Failed to create admin' : 'Failed to create user'),
      );
    },
  });

  const submit = handleSubmit((values) => createMutation.mutate(values));

  return (
    <Modal
      isOpen={isOpen}
      onClose={closeAndReset}
      title={mode === 'admin' ? 'Create Admin' : 'Create User'}
      size="md"
      footer={
        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={closeAndReset} tooltip="Cancel and close">
            Cancel
          </Button>
          <Button
            onClick={() => void submit()}
            isLoading={createMutation.isPending}
            disabled={!isValid || createMutation.isPending}
            tooltip={
              isValid
                ? `Create the ${mode === 'admin' ? 'admin' : 'user'} account`
                : 'Fix the highlighted fields first'
            }
          >
            Create
          </Button>
        </div>
      }
    >
      {/* `noValidate` so our messages show rather than the browser's. Enter still
          submits, matching the registration form. */}
      <form onSubmit={submit} noValidate className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="First Name"
            placeholder="First name"
            leftIcon={<User className="h-4 w-4" />}
            error={errors.firstName?.message}
            required
            {...register('firstName')}
          />
          <Input
            label="Last Name"
            placeholder="Last name"
            leftIcon={<User className="h-4 w-4" />}
            error={errors.lastName?.message}
            required
            {...register('lastName')}
          />
        </div>

        <Input
          label="Email"
          type="email"
          placeholder="user@example.com"
          leftIcon={<Mail className="h-4 w-4" />}
          error={errors.email?.message}
          required
          {...register('email')}
        />

        {/* Sitewide phone control — country-code picker, emits E.164, which is
            the format the backend's e164Phone schema expects. */}
        <PhoneInput
          label="Mobile Number"
          placeholder="9876xxxxxx"
          error={errors.mobileNumber?.message}
          helperText="Optional. Used for OTP verification and notifications."
          value={mobileNumber}
          onValueChange={(val) => setValue('mobileNumber', val, { shouldValidate: true })}
        />

        <Input
          label="Password"
          type={showPassword ? 'text' : 'password'}
          placeholder="Create a password"
          leftIcon={<Lock className="h-4 w-4" />}
          rightIcon={
            <Tooltip content={showPassword ? 'Hide password' : 'Show password'}>
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </Tooltip>
          }
          error={errors.password?.message}
          required
          {...register('password')}
        />
        <PasswordStrength password={password || ''} />

        <Input
          label="Confirm Password"
          type={showConfirm ? 'text' : 'password'}
          placeholder="Re-enter the password"
          leftIcon={<Lock className="h-4 w-4" />}
          rightIcon={
            <Tooltip content={showConfirm ? 'Hide password' : 'Show password'}>
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setShowConfirm(!showConfirm)}
                aria-label={showConfirm ? 'Hide password' : 'Show password'}
              >
                {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </Tooltip>
          }
          error={errors.confirmPassword?.message}
          required
          {...register('confirmPassword')}
        />

        {mode === 'user' && (
          <Select
            label="Role"
            options={roleOptions}
            value={role ?? 'CANDIDATE'}
            onChange={(val) =>
              setValue('role', val as FormValues['role'], { shouldValidate: true })
            }
            clearable={false}
          />
        )}

        <p className="text-xs text-[var(--text-muted)]">
          The account is created unverified — we email a verification code, and the user sets up the
          rest of their profile on first sign-in.
        </p>
      </form>
    </Modal>
  );
}
