'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Building2,
  Camera,
  ImageIcon,
  Info,
  Loader2,
  Save,
  ShieldCheck,
  X,
} from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Tooltip from '@/components/ui/Tooltip';
import Skeleton from '@/components/ui/Skeleton';
import Switch from '@/components/ui/Switch';
import ImageCropper from '@/components/ui/ImageCropper';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { showToast } from '@/components/ui/Toast';
import IdentityConflictDialog from '@/components/company-integrity/IdentityConflictDialog';
import CompanyInfoSection from '@/components/employer-profile/CompanyInfoSection';
import AboutSection from '@/components/employer-profile/AboutSection';
import CultureSection from '@/components/employer-profile/CultureSection';
import BenefitsSection from '@/components/employer-profile/BenefitsSection';
import TechPoliciesSection from '@/components/employer-profile/TechPoliciesSection';
import PeopleSection from '@/components/employer-profile/PeopleSection';
import AwardsFundingSection from '@/components/employer-profile/AwardsFundingSection';
import LegalSection from '@/components/employer-profile/LegalSection';
import ContactSection from '@/components/employer-profile/ContactSection';
import AddressSection from '@/components/employer-profile/AddressSection';
import SocialSection from '@/components/employer-profile/SocialSection';
import OfficePhotosSection, {
  type OfficePhotosApi,
} from '@/components/employer-profile/OfficePhotosSection';
import { companyListSeparators, type ArrayKey } from '@/components/employer-profile/types';
import { splitListEntry, withListItems } from '@/lib/list-entry';
import { adminService } from '@/services/admin.service';
import {
  companyLegalProblem,
  companyProfilePayload,
  companyProfileToForm,
} from '@/lib/company-profile-form';
import { emailsMatch, phonesMatch } from '@/lib/account-contact';
import { identityConflictOf, type IdentityConflictDetail } from '@/types/company-integrity';
import { FILE_LIMITS, QUERY_KEYS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import type { CompanyProfile, UpdateCompanyRequest } from '@/types/employer';
import type { ApiError } from '@/types/api';

/**
 * Staff editing an employer's company profile for them (12 Nov 2026): every
 * section of the employer's own company profile page, the logo and cover
 * image, the account owner's name, and the visibility and notification
 * settings kept on the same record. Same components, same load, checks and
 * save shapes (lib/company-profile-form) and the same API rules (super-admin
 * …/company-profile/full calls the employer's own service, identity checks
 * and all).
 */

type Section =
  | 'company'
  | 'about'
  | 'culture'
  | 'benefits'
  | 'tech'
  | 'people'
  | 'photos'
  | 'awards'
  | 'legal'
  | 'contact'
  | 'address'
  | 'social'
  | 'visibility';

const SECTIONS: { key: Section; label: string; header: string }[] = [
  { key: 'company', label: 'Company Info', header: 'Company Information' },
  { key: 'about', label: 'About', header: 'About Company' },
  { key: 'culture', label: 'Culture & Values', header: 'Culture & Values' },
  { key: 'benefits', label: 'Benefits', header: 'Benefits & Perks' },
  { key: 'tech', label: 'Tech & Policies', header: 'Tech Stack & Policies' },
  { key: 'people', label: 'People', header: 'People' },
  { key: 'photos', label: 'Office Photos', header: 'Office Photos' },
  { key: 'awards', label: 'Awards & Funding', header: 'Awards & Funding' },
  { key: 'legal', label: 'Legal & Financial', header: 'Legal & Financial' },
  { key: 'contact', label: 'Contact', header: 'Contact Information' },
  { key: 'address', label: 'Address', header: 'Address & Locations' },
  { key: 'social', label: 'Social & Links', header: 'Social & Links' },
  { key: 'visibility', label: 'Visibility & Notifications', header: 'Visibility & Notifications' },
];

type CompanyWithSettings = CompanyProfile & {
  notificationPreferences?: Record<string, unknown> | null;
};

interface CompanySettings {
  showCompanyProfile: boolean;
  notificationPreferences: Record<string, unknown>;
}

const NOTIFICATION_CHANNELS: { key: string; label: string; description: string }[] = [
  {
    key: 'emailApplications',
    label: 'Email: new applications',
    description: 'An email for each application',
  },
  {
    key: 'emailMessages',
    label: 'Email: messages from candidates',
    description: 'Candidate messages and replies',
  },
  {
    key: 'emailMarketing',
    label: 'Email: marketing and tips',
    description: 'Product news and hiring tips',
  },
  { key: 'smsAlerts', label: 'SMS alerts', description: 'Important alerts as text messages' },
  { key: 'whatsappNotifications', label: 'WhatsApp', description: 'Notifications on WhatsApp' },
  {
    key: 'inAppNotifications',
    label: 'In-app pop-ups',
    description: 'A pop-up while they use Hire Adda (the bell keeps everything)',
  },
  {
    key: 'webPushNotifications',
    label: 'Browser notifications',
    description: 'Alerts from their browser, even when Hire Adda is closed',
  },
  {
    key: 'weeklyDigest',
    label: 'Weekly digest',
    description: 'A weekly summary of hiring activity',
  },
];

function settingsOf(company: CompanyWithSettings): CompanySettings {
  return {
    // As the employer's own Settings → Privacy reads it (a review hold keeps the choice aside)
    showCompanyProfile: company.integrityPrevPublic ?? company.publicSearchable ?? true,
    notificationPreferences: { ...(company.notificationPreferences ?? {}) },
  };
}

export default function SuperAdminCompanyProfileEditorPage() {
  const params = useParams();
  const userId = params.id as string;
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const canBranding = can(PERM.USERS_EMPLOYERS_COMPANY_LOGO);
  const queryKey = ['admin', 'company-profile-full', userId];
  // The company's office photos, as the employer manages them: changing
  // them takes the logo and cover's permission (canBranding)
  const officePhotosApi = useMemo<OfficePhotosApi>(
    () => ({
      list: async () => (await adminService.getCompanyOfficePhotos(userId)).data,
      upload: async (file, meta) =>
        (await adminService.uploadCompanyOfficePhoto(userId, file, meta)).data,
      update: async (id, meta) =>
        (await adminService.updateCompanyOfficePhoto(userId, id, meta)).data,
      reorder: async (ids) => (await adminService.reorderCompanyOfficePhotos(userId, ids)).data,
      remove: async (id) => (await adminService.removeCompanyOfficePhoto(userId, id)).data,
    }),
    [userId],
  );

  const [activeSection, setActiveSection] = useState<Section>('company');
  const [form, setForm] = useState<UpdateCompanyRequest>({});
  const [settings, setSettings] = useState<CompanySettings | null>(null);
  const [names, setNames] = useState({ firstName: '', lastName: '' });
  const [useAccountContact, setUseAccountContact] = useState(false);
  const [dirty, setDirtyState] = useState(false);
  // A refetch (after a logo or cover upload) keeps edits that aren't saved yet
  const dirtyRef = useRef(false);
  const setDirty = (value: boolean) => {
    dirtyRef.current = value;
    setDirtyState(value);
  };
  const initialRef = useRef('');
  const [identityConflict, setIdentityConflict] = useState<{
    conflict: IdentityConflictDetail;
    payload: UpdateCompanyRequest;
  } | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey,
    queryFn: () => adminService.getCompanyProfileFull(userId),
    enabled: !!userId,
  });
  const company = data?.data as CompanyWithSettings | undefined;
  const contactHidden = Boolean(data?.meta?.contactHidden);

  // The account: its name, and the email and mobile the contact checkbox uses
  const { data: accountData } = useQuery({
    queryKey: QUERY_KEYS.ADMIN.USER_DETAIL(userId),
    queryFn: () => adminService.getUserDetails(userId),
    enabled: !!userId,
  });
  const account = accountData?.data;
  // A team member's notification settings are their own seat's, not the company's
  const isOwner = Boolean(company && (!company.userId || company.userId === userId));

  useEffect(() => {
    if (!company || dirtyRef.current) return;
    queueMicrotask(() => {
      const nextForm = companyProfileToForm(company);
      const nextSettings = settingsOf(company);
      const nextNames = {
        firstName: account?.firstName ?? company.user?.firstName ?? '',
        lastName: account?.lastName ?? company.user?.lastName ?? '',
      };
      initialRef.current = JSON.stringify({
        form: nextForm,
        settings: nextSettings,
        names: nextNames,
      });
      setForm(nextForm);
      setSettings(nextSettings);
      setNames(nextNames);
      setUseAccountContact(
        emailsMatch(company.contactEmail, account?.email) ||
          phonesMatch(company.contactPhone, account?.mobileNumber),
      );
      dirtyRef.current = false;
      setDirtyState(false);
    });
  }, [company, account?.firstName, account?.lastName, account?.email, account?.mobileNumber]);

  const markDirty = (
    nextForm: UpdateCompanyRequest,
    nextSettings: CompanySettings | null,
    nextNames: { firstName: string; lastName: string },
  ) =>
    setDirty(
      JSON.stringify({ form: nextForm, settings: nextSettings, names: nextNames }) !==
        initialRef.current,
    );

  const updateField = <K extends keyof UpdateCompanyRequest>(
    key: K,
    value: UpdateCompanyRequest[K],
  ) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      markDirty(next, settings, names);
      return next;
    });
  };

  // A typed list ("AWS, Docker", a pasted column) adds each item (lib/list-entry.ts)
  const addToArray = (key: ArrayKey, value: string | string[], clearFn: (v: string) => void) => {
    const items =
      typeof value === 'string' ? splitListEntry(value, companyListSeparators(key)) : value;
    const current = (form[key] as string[] | undefined) || [];
    const next = withListItems(current, items);
    if (next.length !== current.length) {
      updateField(key, next as UpdateCompanyRequest[typeof key]);
    }
    clearFn('');
  };

  const removeFromArray = (key: ArrayKey, value: string) => {
    updateField(
      key,
      ((form[key] as string[] | undefined) || []).filter(
        (v) => v !== value,
      ) as UpdateCompanyRequest[typeof key],
    );
  };

  const updateSettings = (patch: Partial<CompanySettings>) => {
    setSettings((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      markDirty(form, next, names);
      return next;
    });
  };

  const updateName = (key: 'firstName' | 'lastName', value: string) => {
    setNames((prev) => {
      const next = { ...prev, [key]: value };
      markDirty(form, settings, next);
      return next;
    });
  };

  // Tick: the account's email and mobile become the contact; untick: clear only those
  const handleUseAccountContact = (checked: boolean) => {
    setUseAccountContact(checked);
    setForm((prev) => {
      const next = checked
        ? {
            ...prev,
            ...(account?.email ? { contactEmail: account.email } : {}),
            ...(account?.mobileNumber ? { contactPhone: account.mobileNumber } : {}),
          }
        : {
            ...prev,
            ...(emailsMatch(prev.contactEmail, account?.email) ? { contactEmail: '' } : {}),
            ...(phonesMatch(prev.contactPhone, account?.mobileNumber) ? { contactPhone: '' } : {}),
          };
      markDirty(next, settings, names);
      return next;
    });
  };

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ADMIN.USER_DETAIL(userId) });
  };

  const saveMutation = useMutation({
    mutationFn: (payload: UpdateCompanyRequest) =>
      adminService.updateCompanyProfileFull(userId, payload),
    onSuccess: () => {
      showToast.success('Company profile saved');
      setIdentityConflict(null);
      setDirty(false);
      refresh();
      queryClient.invalidateQueries({ queryKey: ['company-identity'] });
    },
    onError: (err, payload) => {
      const conflict = identityConflictOf(err);
      if (conflict) {
        setIdentityConflict({ conflict, payload });
        return;
      }
      const e = err as unknown as ApiError;
      showToast.error(e.message || 'Failed to save the company profile');
    },
  });

  const handleSave = async () => {
    // The account's email and mobile go public only with the checkbox ticked
    if (!contactHidden && !useAccountContact) {
      if (
        emailsMatch(form.contactEmail, account?.email) ||
        phonesMatch(form.contactPhone, account?.mobileNumber)
      ) {
        setActiveSection('contact');
        showToast.error(
          'Those are the account\'s own contact details: tick "Use the account\'s contact details" in Contact, or enter different ones',
        );
        return;
      }
    }
    const legalProblem = companyLegalProblem(form);
    if (legalProblem) {
      setActiveSection('legal');
      showToast.error(legalProblem);
      return;
    }
    // The account owner's name lives on the account
    const firstName = names.firstName.trim();
    const lastName = names.lastName.trim();
    if (
      firstName &&
      lastName &&
      (firstName !== (account?.firstName ?? '') || lastName !== (account?.lastName ?? ''))
    ) {
      try {
        await adminService.updateUserProfile(userId, { firstName, lastName });
      } catch (err) {
        const e = err as unknown as ApiError;
        showToast.error(e.message || 'Failed to update the name');
        return;
      }
    }
    saveMutation.mutate({
      ...companyProfilePayload(form),
      ...(settings
        ? {
            showCompanyProfile: settings.showCompanyProfile,
            // The whole object goes back; a team member's live on their seat
            ...(isOwner
              ? {
                  notificationPreferences:
                    settings.notificationPreferences as UpdateCompanyRequest['notificationPreferences'],
                }
              : {}),
          }
        : {}),
    });
  };

  const isIndividual = form.accountType === 'INDIVIDUAL';
  const sectionProps = { form, updateField, addToArray, removeFromArray, isIndividual };
  const current = SECTIONS.find((s) => s.key === activeSection) ?? SECTIONS[0];
  const companyName = company?.companyName || 'Company';

  const renderSection = () => {
    switch (activeSection) {
      case 'company':
        return <CompanyInfoSection {...sectionProps} />;
      case 'about':
        return <AboutSection form={form} updateField={updateField} />;
      case 'culture':
        return <CultureSection {...sectionProps} />;
      case 'benefits':
        return <BenefitsSection {...sectionProps} />;
      case 'tech':
        return <TechPoliciesSection {...sectionProps} />;
      case 'people':
        return <PeopleSection form={form} updateField={updateField} isIndividual={isIndividual} />;
      case 'photos':
        // Saves as it goes, apart from the form
        return (
          <OfficePhotosSection
            api={officePhotosApi}
            queryKey={['admin', 'company-office-photos', userId]}
            canEdit={canBranding}
          />
        );
      case 'awards':
        return <AwardsFundingSection {...sectionProps} />;
      case 'legal':
        return (
          <LegalSection
            form={form}
            updateField={updateField}
            isIndividual={isIndividual}
            isVerified={Boolean(company?.isVerified)}
          />
        );
      case 'contact':
        return (
          <ContactSection
            form={form}
            updateField={updateField}
            useAccountContact={useAccountContact}
            onUseAccountContactChange={handleUseAccountContact}
            isIndividual={isIndividual}
            account={{ email: account?.email ?? null, mobileNumber: account?.mobileNumber ?? null }}
            hideContactDetails={contactHidden}
          />
        );
      case 'address':
        return <AddressSection {...sectionProps} />;
      case 'social':
        return <SocialSection form={form} updateField={updateField} />;
      case 'visibility':
        return settings ? (
          <div className="space-y-6">
            <div className="rounded-lg border border-[var(--border)] p-4">
              <Switch
                id="show-company-profile"
                label="Show the company profile"
                description="The company's page, its place in the company directory and company search. While a review hides the company, this is kept for when it ends."
                checked={settings.showCompanyProfile}
                onChange={() =>
                  updateSettings({ showCompanyProfile: !settings.showCompanyProfile })
                }
              />
            </div>
            {isOwner ? (
              <div className="space-y-4">
                <p className="text-sm font-medium text-[var(--text)]">Notification channels</p>
                {NOTIFICATION_CHANNELS.map((channel) => (
                  <Switch
                    key={channel.key}
                    id={`company-notify-${channel.key}`}
                    label={channel.label}
                    description={channel.description}
                    checked={settings.notificationPreferences[channel.key] !== false}
                    onChange={() =>
                      updateSettings({
                        notificationPreferences: {
                          ...settings.notificationPreferences,
                          [channel.key]: settings.notificationPreferences[channel.key] === false,
                        },
                      })
                    }
                  />
                ))}
                <p className="flex items-start gap-1.5 text-xs text-[var(--text-muted)]">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                  Security and account notices always go out, whatever these say.
                </p>
              </div>
            ) : (
              <p className="text-sm text-[var(--text-muted)]">
                This account is a team member: their notification settings belong to their own seat,
                not the company, and they manage them themselves.
              </p>
            )}
          </div>
        ) : null;
    }
  };

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.USERS_EMPLOYERS_COMPANY_EDIT}
    >
      <IdentityConflictDialog
        conflict={identityConflict?.conflict ?? null}
        busy={saveMutation.isPending}
        onClose={() => setIdentityConflict(null)}
        onConfirm={(keys) => {
          if (identityConflict) {
            saveMutation.mutate({ ...identityConflict.payload, identityAcknowledged: keys });
          }
        }}
      />
      <div className="space-y-6">
        <Link
          href={ROUTES.SUPER_ADMIN.USER_DETAIL(userId)}
          className="hover:text-primary inline-flex items-center gap-1.5 text-sm text-[var(--text-muted)]"
        >
          <ArrowLeft className="h-4 w-4" /> Back to the account
        </Link>

        {isLoading ? (
          <div className="space-y-6">
            <Skeleton variant="rect" height={60} />
            <Skeleton variant="text" lines={10} />
          </div>
        ) : error || !company ? (
          <Card>
            <p className="text-sm text-[var(--text-secondary)]">
              {(error as unknown as ApiError | null)?.message ||
                'This account has no company profile to edit.'}
            </p>
          </Card>
        ) : (
          <>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h1 className="text-2xl font-bold text-[var(--text)]">Edit company profile</h1>
                <p className="mt-1 text-sm break-words text-[var(--text-muted)]">
                  {companyName}
                  {account?.email ? ` · ${account.email}` : ''}
                </p>
              </div>
              <Button
                onClick={handleSave}
                isLoading={saveMutation.isPending}
                disabled={!dirty}
                tooltip="Save every change to this company's profile"
              >
                <Save className="mr-1.5 h-4 w-4" /> Save Changes
              </Button>
            </div>

            <div className="border-primary-100 bg-primary-50 flex gap-3 rounded-xl border p-4 text-sm text-[var(--text-secondary)]">
              <ShieldCheck className="text-primary mt-0.5 h-5 w-5 shrink-0" aria-hidden />
              <p>
                You&apos;re editing {companyName}&apos;s company profile for them: everything here
                is what the employer sees and edits on their own company profile page, and it
                follows the same rules (a new name, PAN or domain is checked against other
                companies, and changing a verified company&apos;s details removes its badge until
                it&apos;s verified again). Your changes are recorded in the audit log under your
                name.
                {contactHidden &&
                  ' The private contact email and phone are hidden from you and stay as they are.'}
              </p>
            </div>

            {canBranding && (
              <div className="grid gap-6 md:grid-cols-2">
                <BrandingImage
                  kind="logo"
                  title="Company logo"
                  hint="JPG, PNG or WebP, up to 5MB. Cropped to a 400×400 square."
                  url={company.logo}
                  upload={(file) => adminService.uploadCompanyLogo(userId, file)}
                  remove={() => adminService.removeCompanyLogo(userId)}
                  onDone={refresh}
                />
                <BrandingImage
                  kind="cover"
                  title="Cover image"
                  hint="JPG, PNG or WebP, up to 5MB. Cropped to 3:1 (1920×640)."
                  url={company.coverImage}
                  upload={(file) => adminService.uploadCompanyCover(userId, file)}
                  remove={() => adminService.removeCompanyCover(userId)}
                  onDone={refresh}
                />
              </div>
            )}

            <Card padding="sm">
              <p className="mb-1 font-medium text-[var(--text)]">Account owner&apos;s name</p>
              <p className="mb-3 text-xs text-[var(--text-muted)]">
                The name on the employer&apos;s account (not the company)
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="First Name"
                  value={names.firstName}
                  onChange={(e) => updateName('firstName', e.target.value)}
                  required
                />
                <Input
                  label="Last Name"
                  value={names.lastName}
                  onChange={(e) => updateName('lastName', e.target.value)}
                  required
                />
              </div>
            </Card>

            <div className="grid gap-6 lg:grid-cols-4">
              <Card padding="sm" className="self-start">
                <nav className="space-y-1" aria-label="Company profile sections">
                  {SECTIONS.map(({ key, label }) => (
                    <Tooltip key={key} content={`Edit ${label}`} className="w-full">
                      <button
                        type="button"
                        onClick={() => setActiveSection(key)}
                        aria-current={activeSection === key ? 'true' : undefined}
                        className={`flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                          activeSection === key
                            ? 'bg-primary-light text-primary'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]'
                        }`}
                      >
                        {label}
                      </button>
                    </Tooltip>
                  ))}
                </nav>
              </Card>

              <div className="min-w-0 space-y-6 lg:col-span-3">
                <Card
                  header={
                    <h2 className="text-lg font-semibold text-[var(--text)]">{current.header}</h2>
                  }
                >
                  <div className="min-w-0">{renderSection()}</div>
                </Card>
                <div className="flex justify-end">
                  <Button
                    onClick={handleSave}
                    isLoading={saveMutation.isPending}
                    disabled={!dirty}
                    tooltip="Save every change to this company's profile"
                  >
                    <Save className="mr-1.5 h-4 w-4" /> Save Changes
                  </Button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}

/** The logo or the cover image: pick, crop, upload; or remove (asks first). */
function BrandingImage({
  kind,
  title,
  hint,
  url,
  upload,
  remove,
  onDone,
}: {
  kind: 'logo' | 'cover';
  title: string;
  hint: string;
  url: string | null | undefined;
  upload: (file: File) => Promise<unknown>;
  remove: () => Promise<unknown>;
  onDone: () => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const isLogo = kind === 'logo';
  const maxSize = isLogo ? FILE_LIMITS.LOGO_MAX_SIZE : FILE_LIMITS.COVER_MAX_SIZE;

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!(FILE_LIMITS.IMAGE_TYPES as readonly string[]).includes(file.type)) {
      showToast.error('Choose a JPG, PNG or WebP image');
      return;
    }
    if (file.size > maxSize) {
      showToast.error('The image must be under 5MB');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setSelected(reader.result as string);
    reader.readAsDataURL(file);
  };

  const cropped = async (blob: Blob) => {
    setBusy(true);
    try {
      await upload(new File([blob], `${kind}.jpg`, { type: 'image/jpeg' }));
      showToast.success(isLogo ? 'Logo updated' : 'Cover image updated');
      onDone();
    } catch (err) {
      const e = err as unknown as ApiError;
      showToast.error(e.message || `Failed to upload the ${isLogo ? 'logo' : 'cover image'}`);
    } finally {
      setBusy(false);
      setSelected(null);
    }
  };

  return (
    <Card padding="sm">
      <p className="mb-1 font-medium text-[var(--text)]">{title}</p>
      <p className="mb-3 text-xs text-[var(--text-muted)]">{hint}</p>
      <div className="flex flex-wrap items-center gap-4">
        <div
          className={`relative flex shrink-0 items-center justify-center overflow-hidden bg-[var(--bg-tertiary)] ${
            isLogo ? 'h-20 w-20 rounded-full' : 'h-20 w-40 max-w-full rounded-lg'
          }`}
        >
          {url ? (
            <img src={url} alt={title} className="h-full w-full object-cover" />
          ) : isLogo ? (
            <Building2 className="h-8 w-8 text-[var(--text-muted)]" />
          ) : (
            <ImageIcon className="h-8 w-8 text-[var(--text-muted)]" />
          )}
          {busy && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/50">
              <Loader2 className="h-5 w-5 animate-spin text-white" />
            </div>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <label className="relative cursor-pointer">
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.webp"
              onChange={pick}
              className="sr-only"
              disabled={busy}
            />
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-sm font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-secondary)]">
              <Camera className="h-4 w-4" />
              {url ? 'Change' : 'Upload'}
            </span>
          </label>
          {url && (
            <button
              type="button"
              onClick={() => setConfirmRemove(true)}
              disabled={busy}
              className="text-error inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-sm font-medium transition-colors hover:bg-[var(--bg-secondary)] disabled:opacity-50"
            >
              <X className="h-4 w-4" />
              Remove
            </button>
          )}
        </div>
      </div>

      {selected && (
        <ImageCropper
          isOpen
          onClose={() => setSelected(null)}
          imageSrc={selected}
          onCropComplete={cropped}
          aspectRatio={isLogo ? 1 : 3}
          circularCrop={isLogo}
          outputWidth={isLogo ? 400 : 1920}
          outputHeight={isLogo ? 400 : 640}
        />
      )}

      <ConfirmDialog
        isOpen={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        onConfirm={async () => {
          setConfirmRemove(false);
          setBusy(true);
          try {
            await remove();
            showToast.success(isLogo ? 'Logo removed' : 'Cover image removed');
            onDone();
          } catch (err) {
            const e = err as unknown as ApiError;
            showToast.error(e.message || 'Failed to remove the image');
          } finally {
            setBusy(false);
          }
        }}
        title={isLogo ? 'Remove the company logo?' : 'Remove the cover image?'}
        message="It comes off the company's page straight away. This can't be undone."
        confirmLabel="Remove"
        isLoading={busy}
      />
    </Card>
  );
}
