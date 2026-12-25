'use client';

import { useState, useEffect, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Building2, Eye, ImageIcon, Save, Upload, X, Loader2, Camera } from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';
import { ROUTES } from '@/constants/routes';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import ProgressBar from '@/components/ui/ProgressBar';
import Skeleton from '@/components/ui/Skeleton';
import { showToast } from '@/components/ui/Toast';
import ImageCropper from '@/components/ui/ImageCropper';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { employerService } from '@/services/employer.service';
import { authService } from '@/services/auth.service';
import IdentityConflictDialog from '@/components/company-integrity/IdentityConflictDialog';
import IntegrityBanner from '@/components/company-integrity/IntegrityBanner';
import { identityConflictOf, type IdentityConflictDetail } from '@/types/company-integrity';
import { useAuthStore } from '@/store/auth.store';
import { emailsMatch, phonesMatch } from '@/lib/account-contact';
import { FILE_LIMITS } from '@/constants/config';
import { QUERY_KEYS } from '@/constants/config';
import type { UpdateCompanyRequest } from '@/types/employer';
import {
  companyLegalProblem,
  companyProfilePayload,
  companyProfileToForm,
} from '@/lib/company-profile-form';
import type { ApiError } from '@/types/api';
import { companyListSeparators, type ArrayKey } from '@/components/employer-profile/types';
import { splitListEntry, withListItems } from '@/lib/list-entry';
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
import { useTeamContext } from '@/hooks/use-team-context';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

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
  | 'social';

const sections: { key: Section; label: string }[] = [
  { key: 'company', label: 'Company Info' },
  { key: 'about', label: 'About' },
  { key: 'culture', label: 'Culture & Values' },
  { key: 'benefits', label: 'Benefits' },
  { key: 'tech', label: 'Tech & Policies' },
  { key: 'people', label: 'People' },
  { key: 'photos', label: 'Office Photos' },
  { key: 'awards', label: 'Awards & Funding' },
  { key: 'legal', label: 'Legal & Financial' },
  { key: 'contact', label: 'Contact' },
  { key: 'address', label: 'Address' },
  { key: 'social', label: 'Social & Links' },
];

const SECTION_HEADERS: Record<Section, string> = {
  company: 'Company Information',
  about: 'About Company',
  culture: 'Culture & Values',
  benefits: 'Benefits & Perks',
  tech: 'Tech Stack & Policies',
  people: 'People',
  photos: 'Office Photos',
  awards: 'Awards & Funding',
  legal: 'Legal & Financial',
  contact: 'Contact Information',
  address: 'Address & Locations',
  social: 'Social & Links',
};

/** The company's office photos (the page's Gallery), through the employer's own API */
const officePhotosApi: OfficePhotosApi = {
  list: async () => (await employerService.getOfficePhotos()).data,
  upload: async (file, meta) => (await employerService.uploadOfficePhoto(file, meta)).data,
  update: async (id, meta) => (await employerService.updateOfficePhoto(id, meta)).data,
  reorder: async (ids) => (await employerService.reorderOfficePhotos(ids)).data,
  remove: async (id) => (await employerService.removeOfficePhoto(id)).data,
};

// ---------------------------------------------------------------------------
// Page Component
// ---------------------------------------------------------------------------

export default function CompanyProfilePage() {
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const { user } = useAuthStore();
  // A team member whose role doesn't include editing the company page sees it read-only
  const team = useTeamContext();
  const canEdit = team.can('company.edit');
  const [activeSection, setActiveSection] = useState<Section>('company');

  const handleSectionChange = (section: Section) => {
    setActiveSection(section);
    const url = new URL(window.location.href);
    url.searchParams.set('section', section);
    window.history.replaceState({}, '', url.toString());
  };

  const [form, setForm] = useState<UpdateCompanyRequest>({});
  const [formDirty, setFormDirty] = useState(false);
  // Consent flag for using the ACCOUNT email/mobile as the public company
  // contact. Initialised from the saved row on hydration (legacy rows
  // where the old auto-prefill stored the account values arrive checked
  // + locked); save-time validation blocks account values without it.
  const [useAccountContact, setUseAccountContact] = useState(false);
  const initialFormRef = useRef<string>('');

  // Personal name state (lives on User model, not CompanyProfile)
  const [firstName, setFirstName] = useState(user?.firstName || '');
  const [lastName, setLastName] = useState(user?.lastName || '');

  // Sync name state when user data loads/changes
  useEffect(() => {
    if (user) {
      setFirstName(user.firstName || '');
      setLastName(user.lastName || '');
    }
  }, [user]);

  // Logo cropper state
  const [logoCropperOpen, setLogoCropperOpen] = useState(false);
  const [selectedLogoImage, setSelectedLogoImage] = useState<string | null>(null);
  const [isLogoUploading, setIsLogoUploading] = useState(false);

  // Cover image cropper state
  const [coverCropperOpen, setCoverCropperOpen] = useState(false);
  const [selectedCoverImage, setSelectedCoverImage] = useState<string | null>(null);
  const [isCoverUploading, setIsCoverUploading] = useState(false);

  // Confirm dialog state
  const [showRemoveLogoConfirm, setShowRemoveLogoConfirm] = useState(false);
  const [showRemoveCoverConfirm, setShowRemoveCoverConfirm] = useState(false);

  // Deep-link: read ?section= and ?focus= query params
  useEffect(() => {
    const section = searchParams.get('section');
    if (section && sections.some((s) => s.key === section)) {
      queueMicrotask(() => setActiveSection(section as Section));
    }
  }, [searchParams]);

  useEffect(() => {
    const focus = searchParams.get('focus');
    if (focus) {
      const timer = setTimeout(() => {
        const el = document.getElementById(focus);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [searchParams, activeSection]);

  // -----------------------------------------------------------------------
  // Data fetching
  // -----------------------------------------------------------------------

  const { data: companyData, isLoading } = useQuery({
    queryKey: QUERY_KEYS.EMPLOYERS.COMPANY,
    queryFn: () => employerService.getCompany(),
  });

  const { data: completenessData } = useQuery({
    queryKey: QUERY_KEYS.EMPLOYERS.COMPLETENESS,
    queryFn: () => employerService.getCompleteness(),
  });

  const company = companyData?.data;
  const completeness = completenessData?.data;

  useEffect(() => {
    if (company) {
      queueMicrotask(() => {
        const initial = companyProfileToForm(company);
        initialFormRef.current = JSON.stringify(initial);
        setFormDirty(false);
        setForm(initial);
        // Derive consent from the data itself: a saved contact that
        // matches the account values means the account details ARE in
        // use (the old prefill era stored them silently) — arrive
        // checked so the fields show locked, and unchecking clears them.
        setUseAccountContact(
          emailsMatch(company.contactEmail, user?.email) ||
            phonesMatch(company.contactPhone, user?.mobileNumber),
        );
      });
    }
  }, [company, user?.email, user?.mobileNumber]);

  // -----------------------------------------------------------------------
  // Mutations
  // -----------------------------------------------------------------------

  // Company integrity: the payload a save sent when it matched another
  // company, to send again with the owner's confirmation.
  const [identityConflict, setIdentityConflict] = useState<{
    conflict: IdentityConflictDetail;
    payload: UpdateCompanyRequest;
  } | null>(null);

  const updateMutation = useMutation({
    mutationFn: (data: UpdateCompanyRequest) => employerService.updateCompany(data),
    onSuccess: () => {
      setFormDirty(false);
      setIdentityConflict(null);
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.EMPLOYERS.COMPANY });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.EMPLOYERS.COMPLETENESS });
      queryClient.invalidateQueries({ queryKey: ['company-identity'] });
      showToast.success('Company profile updated!');
    },
    onError: (err, payload) => {
      const conflict = identityConflictOf(err);
      if (conflict) {
        setIdentityConflict({ conflict, payload });
        return;
      }
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to update profile');
    },
  });

  const logoMutation = useMutation({
    mutationFn: (file: File) => employerService.uploadLogo(file),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.EMPLOYERS.COMPANY });
      showToast.success('Logo uploaded!');
      setIsLogoUploading(false);
      setSelectedLogoImage(null);
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to upload logo');
      setIsLogoUploading(false);
    },
  });

  const removeLogoMutation = useMutation({
    mutationFn: () => employerService.removeLogo(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.EMPLOYERS.COMPANY });
      showToast.success('Logo removed');
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error?.message || 'Failed to remove logo');
    },
  });

  const coverImageMutation = useMutation({
    mutationFn: (file: File) => employerService.uploadCoverImage(file),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.EMPLOYERS.COMPANY });
      showToast.success('Cover image uploaded!');
      setIsCoverUploading(false);
      setSelectedCoverImage(null);
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error.message || 'Failed to upload cover image');
      setIsCoverUploading(false);
    },
  });

  const removeCoverImageMutation = useMutation({
    mutationFn: () => employerService.removeCoverImage(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.EMPLOYERS.COMPANY });
      showToast.success('Cover image removed');
    },
    onError: (err) => {
      const error = err as unknown as ApiError;
      showToast.error(error?.message || 'Failed to remove cover image');
    },
  });

  // -----------------------------------------------------------------------
  // Logo handlers
  // -----------------------------------------------------------------------

  const handleLogoFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!(FILE_LIMITS.IMAGE_TYPES as readonly string[]).includes(file.type)) {
      showToast.error('Please select a JPG, PNG, or WebP image');
      return;
    }
    if (file.size > FILE_LIMITS.LOGO_MAX_SIZE) {
      showToast.error('Logo must be under 5MB');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setSelectedLogoImage(reader.result as string);
      setLogoCropperOpen(true);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleLogoCropComplete = async (blob: Blob) => {
    setIsLogoUploading(true);
    const file = new File([blob], 'logo.jpg', { type: 'image/jpeg' });
    logoMutation.mutate(file);
  };

  // -----------------------------------------------------------------------
  // Cover Image handlers
  // -----------------------------------------------------------------------

  const handleCoverFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!(FILE_LIMITS.IMAGE_TYPES as readonly string[]).includes(file.type)) {
      showToast.error('Please select a JPG, PNG, or WebP image');
      return;
    }
    if (file.size > FILE_LIMITS.COVER_MAX_SIZE) {
      showToast.error('Cover image must be under 5MB');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setSelectedCoverImage(reader.result as string);
      setCoverCropperOpen(true);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleCoverCropComplete = async (blob: Blob) => {
    setIsCoverUploading(true);
    const file = new File([blob], 'cover.jpg', { type: 'image/jpeg' });
    coverImageMutation.mutate(file);
  };

  // -----------------------------------------------------------------------
  // Field helpers
  // -----------------------------------------------------------------------

  const updateField = <K extends keyof UpdateCompanyRequest>(
    key: K,
    value: UpdateCompanyRequest[K],
  ) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      setFormDirty(JSON.stringify(next) !== initialFormRef.current);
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

  // Tick: copy whichever account values exist into the contact fields
  // (ContactSection locks them). Untick: clear ONLY account-derived
  // values so a manually-typed different email/phone isn't wiped.
  const handleUseAccountContact = (checked: boolean) => {
    setUseAccountContact(checked);
    setForm((prev) => {
      const next = checked
        ? {
            ...prev,
            ...(user?.email ? { contactEmail: user.email } : {}),
            ...(user?.mobileNumber ? { contactPhone: user.mobileNumber } : {}),
          }
        : {
            ...prev,
            ...(emailsMatch(prev.contactEmail, user?.email) ? { contactEmail: '' } : {}),
            ...(phonesMatch(prev.contactPhone, user?.mobileNumber) ? { contactPhone: '' } : {}),
          };
      setFormDirty(JSON.stringify(next) !== initialFormRef.current);
      return next;
    });
  };

  const handleSave = async () => {
    // Consent gate — account email/mobile may only be used as the public
    // contact via the checkbox in the Contact section. Format-tolerant
    // matching (case/whitespace for email, last-10-digits for phone) so
    // a manual retype can't dodge it.
    if (!useAccountContact) {
      if (
        emailsMatch(form.contactEmail, user?.email) ||
        phonesMatch(form.contactPhone, user?.mobileNumber)
      ) {
        handleSectionChange('contact');
        showToast.error(
          'Those are your account contact details — tick "Use my account contact details" in the Contact section, or enter different ones',
        );
        return;
      }
    }

    // The Legal section's checks (PAN for every employer, then GSTIN, CIN,
    // LLPIN, TAN and whose PAN it is): the first problem stops the save
    const legalProblem = companyLegalProblem(form);
    if (legalProblem) {
      handleSectionChange('legal');
      showToast.error(legalProblem);
      return;
    }

    // Save name if changed (lives on User model, not CompanyProfile)
    const nameChanged =
      firstName !== (user?.firstName || '') || lastName !== (user?.lastName || '');
    if (nameChanged && firstName.trim() && lastName.trim()) {
      try {
        const res = await authService.updateProfile({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
        });
        if (res.data?.user) {
          const { user: signedIn, setUser } = useAuthStore.getState();
          setUser({ ...signedIn, ...res.data.user });
        }
      } catch (err) {
        const error = err as unknown as ApiError;
        showToast.error(error.message || 'Failed to update name');
        return;
      }
    }

    updateMutation.mutate(companyProfilePayload(form));
  };

  // -----------------------------------------------------------------------
  // Loading state
  // -----------------------------------------------------------------------

  if (isLoading) {
    return (
      <DashboardLayout requiredRole={['EMPLOYER']}>
        <div className="space-y-6">
          <Skeleton variant="rect" height={60} />
          <Skeleton variant="text" lines={10} />
        </div>
      </DashboardLayout>
    );
  }

  // -----------------------------------------------------------------------
  // Section content
  // -----------------------------------------------------------------------

  const isIndividual = form.accountType === 'INDIVIDUAL';
  const sectionProps = { form, updateField, addToArray, removeFromArray, isIndividual };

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
        // Saves as it goes, apart from the form (Save Changes doesn't apply)
        return (
          <OfficePhotosSection
            api={officePhotosApi}
            queryKey={QUERY_KEYS.EMPLOYERS.OFFICE_PHOTOS}
            canEdit={canEdit}
            onChanged={() => {
              queryClient.invalidateQueries({ queryKey: QUERY_KEYS.EMPLOYERS.COMPLETENESS });
              queryClient.invalidateQueries({ queryKey: ['employer', 'company-preview'] });
            }}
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
          />
        );
      case 'address':
        return <AddressSection {...sectionProps} />;
      case 'social':
        return <SocialSection form={form} updateField={updateField} />;
    }
  };

  // -----------------------------------------------------------------------
  // Render
  // -----------------------------------------------------------------------

  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <IdentityConflictDialog
        conflict={identityConflict?.conflict ?? null}
        busy={updateMutation.isPending}
        onClose={() => setIdentityConflict(null)}
        onConfirm={(keys) => {
          if (identityConflict) {
            updateMutation.mutate({ ...identityConflict.payload, identityAcknowledged: keys });
          }
        }}
      />
      <div className="space-y-6">
        <IntegrityBanner show={['status', 'unclaimed']} />
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-[var(--text)]">Company Profile</h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              {canEdit ? 'Manage your company information' : "Your company's information"}
            </p>
          </div>
          <div className="flex gap-2">
            <Tooltip content="Preview how candidates will see your profile">
              <Link href={ROUTES.EMPLOYER.PROFILE_PREVIEW}>
                <Button variant="outline" tooltip="Preview your company profile as a candidate">
                  <Eye className="mr-1.5 h-4 w-4" /> Preview as Candidate
                </Button>
              </Link>
            </Tooltip>
            {canEdit && (
              <Button
                onClick={handleSave}
                isLoading={updateMutation.isPending}
                disabled={
                  !formDirty &&
                  firstName === (user?.firstName || '') &&
                  lastName === (user?.lastName || '')
                }
                tooltip="Save all profile changes"
              >
                <Save className="mr-1.5 h-4 w-4" /> Save Changes
              </Button>
            )}
          </div>
        </div>
        {!canEdit && team.context && (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-4 text-sm text-[var(--text-secondary)]">
            You can see {team.context.company.name}&apos;s page. Changing it is for people whose
            role includes &ldquo;Edit the company page&rdquo;: ask the company&apos;s owner or an
            admin.
          </div>
        )}

        {/* Completeness */}
        {completeness && completeness.score < 100 && (
          <Card padding="sm">
            <div className="flex items-center gap-4">
              <div className="flex-1">
                <p className="text-sm font-medium text-[var(--text)]">
                  Profile Completeness: {completeness.score}%
                </p>
                <ProgressBar
                  value={completeness.score}
                  color={
                    completeness.score >= 80
                      ? 'success'
                      : completeness.score >= 50
                        ? 'warning'
                        : 'error'
                  }
                  size="sm"
                  className="mt-2"
                />
                {completeness.sections.filter((s) => !s.completed).length > 0 && (
                  <p className="mt-1.5 text-xs text-[var(--text-muted)]">
                    Missing:{' '}
                    {completeness.sections
                      .filter((s) => !s.completed)
                      .slice(0, 3)
                      .map((s) => s.name)
                      .join(', ')}
                    {completeness.sections.filter((s) => !s.completed).length > 3 &&
                      ` +${completeness.sections.filter((s) => !s.completed).length - 3} more`}
                  </p>
                )}
              </div>
            </div>
          </Card>
        )}

        {/* Logo */}
        <Card padding="sm">
          <div>
            <p className="mb-2 font-medium text-[var(--text)]">Company Logo</p>
            <p className="mb-3 text-xs text-[var(--text-muted)]">
              Upload your company logo (aspect ratio 1:1, max 5MB)
            </p>
            <div className="flex items-center gap-4">
              <div className="relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[var(--bg-tertiary)]">
                {company?.logo ? (
                  <img
                    src={company.logo}
                    alt={company?.companyName || 'Company logo'}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <Building2 className="h-10 w-10 text-[var(--text-muted)]" />
                )}
                {isLogoUploading && (
                  <div className="absolute inset-0 flex items-center justify-center rounded-xl bg-black/50">
                    <Loader2 className="h-5 w-5 animate-spin text-white" />
                  </div>
                )}
              </div>
              {canEdit && (
                <div className="flex flex-col gap-2">
                  <label className="relative cursor-pointer">
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp"
                      onChange={handleLogoFileSelect}
                      className="sr-only"
                      disabled={isLogoUploading}
                    />
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-sm font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-secondary)]">
                      <Camera className="h-4 w-4" />
                      {company?.logo ? 'Change Logo' : 'Upload Logo'}
                    </span>
                  </label>
                  {company?.logo && (
                    <Tooltip content="Remove your company logo" className="w-full">
                      <button
                        onClick={() => setShowRemoveLogoConfirm(true)}
                        disabled={isLogoUploading}
                        className="text-error inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-sm font-medium transition-colors hover:bg-[var(--bg-secondary)] disabled:opacity-50"
                      >
                        <X className="h-4 w-4" />
                        Remove Logo
                      </button>
                    </Tooltip>
                  )}
                </div>
              )}
            </div>
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              JPG, PNG, or WebP. Max 5MB. Will be cropped to 1:1 aspect ratio (400x400px).
            </p>
          </div>

          {selectedLogoImage && (
            <ImageCropper
              isOpen={logoCropperOpen}
              onClose={() => {
                setLogoCropperOpen(false);
                setSelectedLogoImage(null);
              }}
              imageSrc={selectedLogoImage}
              onCropComplete={handleLogoCropComplete}
              aspectRatio={1}
              circularCrop={true}
              outputWidth={400}
              outputHeight={400}
            />
          )}

          <ConfirmDialog
            isOpen={showRemoveLogoConfirm}
            onClose={() => setShowRemoveLogoConfirm(false)}
            onConfirm={async () => {
              try {
                setIsLogoUploading(true);
                setShowRemoveLogoConfirm(false);
                await removeLogoMutation.mutateAsync();
              } catch {
                // Error already handled in mutation
              } finally {
                setIsLogoUploading(false);
              }
            }}
            title="Remove Company Logo"
            message="Are you sure you want to remove your company logo? This action cannot be undone."
            confirmLabel="Remove"
            isLoading={isLogoUploading}
          />
        </Card>

        {/* Cover Image */}
        <Card padding="sm">
          <div>
            <p className="mb-2 font-medium text-[var(--text)]">Cover Image</p>
            <p className="mb-3 text-xs text-[var(--text-muted)]">
              Upload a banner image for your company profile (aspect ratio 3:1, max 10MB)
            </p>
            <div className="flex items-center gap-4">
              <div className="relative flex h-32 w-48 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[var(--bg-tertiary)]">
                {company?.coverImage ? (
                  <img
                    src={company.coverImage}
                    alt="Company cover"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <ImageIcon className="h-12 w-12 text-[var(--text-muted)]" />
                )}
                {isCoverUploading && (
                  <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/50">
                    <Loader2 className="h-6 w-6 animate-spin text-white" />
                  </div>
                )}
              </div>
              {canEdit && (
                <div className="flex flex-col gap-2">
                  <label className="relative cursor-pointer">
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp"
                      onChange={handleCoverFileSelect}
                      className="sr-only"
                      disabled={isCoverUploading}
                    />
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-sm font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg-secondary)]">
                      <Camera className="h-4 w-4" />
                      {company?.coverImage ? 'Change Cover' : 'Upload Cover'}
                    </span>
                  </label>
                  {company?.coverImage && (
                    <Tooltip content="Remove your cover image" className="w-full">
                      <button
                        onClick={() => setShowRemoveCoverConfirm(true)}
                        disabled={isCoverUploading}
                        className="text-error inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-sm font-medium transition-colors hover:bg-[var(--bg-secondary)] disabled:opacity-50"
                      >
                        <X className="h-4 w-4" />
                        Remove Cover
                      </button>
                    </Tooltip>
                  )}
                </div>
              )}
            </div>
            <p className="mt-2 text-xs text-[var(--text-muted)]">
              JPG, PNG, or WebP. Max 5MB. Will be cropped to 3:1 aspect ratio (1920x640px).
            </p>
          </div>

          {selectedCoverImage && (
            <ImageCropper
              isOpen={coverCropperOpen}
              onClose={() => {
                setCoverCropperOpen(false);
                setSelectedCoverImage(null);
              }}
              imageSrc={selectedCoverImage}
              onCropComplete={handleCoverCropComplete}
              aspectRatio={3}
              circularCrop={false}
              outputWidth={1920}
              outputHeight={640}
            />
          )}

          <ConfirmDialog
            isOpen={showRemoveCoverConfirm}
            onClose={() => setShowRemoveCoverConfirm(false)}
            onConfirm={async () => {
              try {
                setIsCoverUploading(true);
                setShowRemoveCoverConfirm(false);
                await removeCoverImageMutation.mutateAsync();
              } catch {
                // Error already handled in mutation
              } finally {
                setIsCoverUploading(false);
              }
            }}
            title="Remove Cover Image"
            message="Are you sure you want to remove your cover image? This action cannot be undone."
            confirmLabel="Remove"
            isLoading={isCoverUploading}
          />
        </Card>

        {/* Your Name */}
        <Card padding="sm">
          <div>
            <p className="mb-2 font-medium text-[var(--text)]">Your Name</p>
            <p className="mb-3 text-xs text-[var(--text-muted)]">
              Your personal name for account identification
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="First Name"
                placeholder="Enter your first name"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                required
              />
              <Input
                label="Last Name"
                placeholder="Enter your last name"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                required
              />
            </div>
          </div>
        </Card>

        <div className="grid gap-6 lg:grid-cols-4">
          {/* Sidebar */}
          <Card padding="sm">
            <nav className="space-y-1">
              {sections.map(({ key, label }) => (
                <Tooltip key={key} content={`Edit ${label} section`}>
                  <button
                    type="button"
                    onClick={() => handleSectionChange(key)}
                    className={`flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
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

          {/* Content */}
          <div className="space-y-6 lg:col-span-3">
            <Card
              header={
                <h2 className="text-lg font-semibold text-[var(--text)]">
                  {SECTION_HEADERS[activeSection]}
                </h2>
              }
            >
              <fieldset disabled={!canEdit} className="min-w-0">
                {renderSection()}
              </fieldset>
            </Card>

            {canEdit && (
              <div className="flex justify-end">
                <Button
                  onClick={handleSave}
                  isLoading={updateMutation.isPending}
                  tooltip="Save all profile changes"
                >
                  <Save className="mr-1.5 h-4 w-4" /> Save Changes
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
