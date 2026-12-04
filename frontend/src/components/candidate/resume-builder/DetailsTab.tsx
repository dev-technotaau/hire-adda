'use client';

import Link from 'next/link';
import { Circle, ImageOff, Square, SquareRoundCorner } from 'lucide-react';
import { ROUTES } from '@/constants/routes';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/Textarea';
import type {
  ResumeBuilderData,
  ResumeBuilderTemplate,
  ResumeDesignSettings,
} from '@/types/resume-builder';
import { LINK_NAMES, namesList } from './design-utils';
import { PanelSection, PremiumBadge, Segmented, ToggleRow } from './controls';

interface Props {
  data: ResumeBuilderData;
  draft: ResumeDesignSettings;
  template: ResumeBuilderTemplate;
  isPremium: boolean;
  update: (fn: (d: ResumeDesignSettings) => ResumeDesignSettings, key?: string) => void;
}

/** The photo, the title line and summary, contact details and the optional parts */
export default function DetailsTab({ data, draft, template, isPremium, update }: Props) {
  const showPhoto = draft.photo.show ?? template.photoDefault;
  const icons = draft.icons ?? template.icons;
  const lockPremium = !isPremium;
  const profileLink = (section: string) => `${ROUTES.CANDIDATE.PROFILE}?section=${section}`;

  return (
    <div>
      <PanelSection title="Photo" description="Your profile photo, cropped to your face.">
        {!template.photo ? (
          <p className="flex items-start gap-2 text-xs text-[var(--text-muted)]">
            <ImageOff className="mt-0.5 h-3.5 w-3.5 flex-none" aria-hidden="true" />
            {template.name} has no place for a photo.{' '}
            {namesList(data.templates.filter((t) => t.photo).map((t) => t.name))} do.
          </p>
        ) : (
          <>
            <ToggleRow
              id="rb-photo"
              label="Show my photo"
              checked={showPhoto}
              onChange={(show) =>
                update((d) => ({
                  ...d,
                  photo: { ...d.photo, show: show === template.photoDefault ? null : show },
                }))
              }
            />
            {showPhoto && !data.hasPhoto && (
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                You haven’t added a photo yet.{' '}
                <Link
                  href={profileLink('personal')}
                  className="text-primary font-semibold hover:underline"
                >
                  Add one on your profile
                </Link>
                .
              </p>
            )}
            {showPhoto && (
              <div className="mt-2">
                <Segmented
                  ariaLabel="Photo shape"
                  value={draft.photo.shape}
                  onChange={(shape) => update((d) => ({ ...d, photo: { ...d.photo, shape } }))}
                  options={[
                    { value: 'circle', label: 'Circle', icon: <Circle className="h-3.5 w-3.5" /> },
                    {
                      value: 'rounded',
                      label: 'Rounded',
                      icon: <SquareRoundCorner className="h-3.5 w-3.5" />,
                    },
                    { value: 'square', label: 'Square', icon: <Square className="h-3.5 w-3.5" /> },
                  ]}
                />
              </div>
            )}
          </>
        )}
      </PanelSection>

      <PanelSection
        title="Title line"
        description="The line under your name. Write one just for this resume, or use your profile’s."
        premium={lockPremium && draft.headline !== null}
      >
        <Segmented
          ariaLabel="Title line"
          value={draft.headline === null ? 'profile' : 'custom'}
          onChange={(mode) =>
            update((d) => ({
              ...d,
              headline: mode === 'profile' ? null : (d.headline ?? data.profile.headline ?? ''),
            }))
          }
          options={[
            { value: 'profile', label: 'From my profile' },
            { value: 'custom', label: 'This resume only', premium: lockPremium },
          ]}
        />
        {draft.headline === null ? (
          <p className="mt-2 text-xs text-[var(--text-muted)]">
            {data.profile.headline
              ? `“${data.profile.headline}”`
              : 'Your profile has no headline yet.'}
          </p>
        ) : (
          <Input
            className="mt-2"
            inputSize="sm"
            value={draft.headline}
            maxLength={data.limits.headline}
            placeholder="e.g. Data Analyst · SQL, Python, Power BI"
            onChange={(e) => update((d) => ({ ...d, headline: e.target.value }), 'headline')}
            aria-label="Title line for this resume"
          />
        )}
      </PanelSection>

      <PanelSection
        title="Summary"
        description="A few lines about you, aimed at the roles you want."
        premium={lockPremium && draft.summary !== null}
      >
        <Segmented
          ariaLabel="Summary"
          value={draft.summary === null ? 'profile' : 'custom'}
          onChange={(mode) =>
            update((d) => ({
              ...d,
              summary: mode === 'profile' ? null : (d.summary ?? data.profile.summary ?? ''),
            }))
          }
          options={[
            { value: 'profile', label: 'From my profile' },
            { value: 'custom', label: 'This resume only', premium: lockPremium },
          ]}
        />
        {draft.summary === null ? (
          <p className="mt-2 line-clamp-3 text-xs text-[var(--text-muted)]">
            {data.profile.summary ?? 'Your profile has no summary yet.'}
          </p>
        ) : (
          <div className="mt-2">
            <Textarea
              rows={5}
              value={draft.summary}
              maxLength={data.limits.summary}
              onChange={(e) => update((d) => ({ ...d, summary: e.target.value }), 'summary')}
              aria-label="Summary for this resume"
            />
            <p className="mt-1 text-right text-[11px] text-[var(--text-muted)] tabular-nums">
              {draft.summary.length}/{data.limits.summary}
            </p>
          </div>
        )}
      </PanelSection>

      <PanelSection
        title="Contact details"
        description="Choose what this resume shares. Recruiters reach you through what you leave on."
      >
        <ToggleRow
          id="rb-email"
          label="Email"
          checked={draft.contact.email}
          onChange={(email) => update((d) => ({ ...d, contact: { ...d.contact, email } }))}
        />
        <ToggleRow
          id="rb-phone"
          label="Phone"
          checked={draft.contact.phone}
          onChange={(phone) => update((d) => ({ ...d, contact: { ...d.contact, phone } }))}
        />
        {data.profile.altEmail && (
          <ToggleRow
            id="rb-email2"
            label="Second email"
            description={data.profile.altEmail}
            checked={draft.contact.altEmail}
            onChange={(altEmail) => update((d) => ({ ...d, contact: { ...d.contact, altEmail } }))}
          />
        )}
        {data.profile.altPhone && (
          <ToggleRow
            id="rb-phone2"
            label="Second phone"
            description={data.profile.altPhone}
            checked={draft.contact.altPhone}
            onChange={(altPhone) => update((d) => ({ ...d, contact: { ...d.contact, altPhone } }))}
          />
        )}
        <ToggleRow
          id="rb-location"
          label="Location"
          checked={draft.contact.location}
          onChange={(location) => update((d) => ({ ...d, contact: { ...d.contact, location } }))}
        />
        {draft.contact.location && data.profile.address && (
          <ToggleRow
            id="rb-address"
            label="Full postal address instead of the city"
            description={data.profile.address}
            checked={draft.contact.address}
            onChange={(address) => update((d) => ({ ...d, contact: { ...d.contact, address } }))}
          />
        )}
        {data.profile.pronouns && (
          <ToggleRow
            id="rb-pronouns"
            label="Pronouns"
            description={data.profile.pronouns}
            checked={draft.contact.pronouns}
            onChange={(pronouns) => update((d) => ({ ...d, contact: { ...d.contact, pronouns } }))}
          />
        )}
        {data.links.map((kind) => (
          <ToggleRow
            key={kind}
            id={`rb-link-${kind}`}
            label={LINK_NAMES[kind]}
            checked={!draft.contact.hiddenLinks.includes(kind)}
            onChange={(on) =>
              update((d) => ({
                ...d,
                contact: {
                  ...d.contact,
                  hiddenLinks: on
                    ? d.contact.hiddenLinks.filter((k) => k !== kind)
                    : [...d.contact.hiddenLinks, kind],
                },
              }))
            }
          />
        ))}
        {data.links.length === 0 && (
          <p className="py-1 text-xs text-[var(--text-muted)]">
            No links yet.{' '}
            <Link
              href={profileLink('social')}
              className="text-primary font-semibold hover:underline"
            >
              Add LinkedIn, GitHub or a portfolio
            </Link>
            .
          </p>
        )}
        <div className="mt-2 space-y-2">
          <Segmented
            ariaLabel="How links print"
            value={draft.linkStyle}
            onChange={(linkStyle) => update((d) => ({ ...d, linkStyle }))}
            options={[
              {
                value: 'short',
                label: 'linkedin.com/in/you',
                hint: 'The web address, without https://',
              },
              {
                value: 'label',
                label: 'LinkedIn',
                hint: 'The name only (still a link in the PDF)',
              },
            ]}
          />
          <ToggleRow
            id="rb-icons"
            label="Icons beside contact details"
            checked={icons}
            onChange={(on) => update((d) => ({ ...d, icons: on === template.icons ? null : on }))}
          />
        </div>
      </PanelSection>

      <PanelSection title="Also include">
        <ToggleRow
          id="rb-availability"
          label="Availability and job preferences"
          description="Notice period, preferred locations, relocation, job types, work modes, shift and travel"
          checked={draft.include.availability}
          onChange={(availability) =>
            update((d) => ({ ...d, include: { ...d.include, availability } }))
          }
        />
        <ToggleRow
          id="rb-personal"
          label="Personal details"
          description="Date of birth, gender, marital status, nationality, hometown, driving licence, own vehicle, a valid passport (never its number) and veteran status. Salary, category and disability are never printed."
          checked={draft.include.personal}
          onChange={(personal) => update((d) => ({ ...d, include: { ...d.include, personal } }))}
        />
        {data.profile.careerBreak && (
          <ToggleRow
            id="rb-career-break"
            label="Career break"
            description={`“${data.profile.careerBreak}”, with your availability. Off unless you turn it on.`}
            checked={draft.include.careerBreak}
            onChange={(careerBreak) =>
              update((d) => ({ ...d, include: { ...d.include, careerBreak } }))
            }
          />
        )}
        <ToggleRow
          id="rb-declaration"
          label="Declaration"
          description="“I hereby declare…” with the place and date, as many employers in India expect."
          checked={draft.include.declaration}
          onChange={(declaration) =>
            update((d) => ({ ...d, include: { ...d.include, declaration } }))
          }
        />
        {draft.include.declaration && (
          // The space above goes outside the field: an Input's className is its box's
          <div className="mt-1">
            <Input
              inputSize="sm"
              label="Place"
              value={draft.declarationPlace ?? ''}
              maxLength={60}
              placeholder={data.profile.city ?? 'Your city'}
              onChange={(e) =>
                update(
                  (d) => ({ ...d, declarationPlace: e.target.value ? e.target.value : null }),
                  'declarationPlace',
                )
              }
            />
          </div>
        )}
      </PanelSection>
      {lockPremium && (draft.headline !== null || draft.summary !== null) && (
        <p className="px-5 pb-4 text-xs text-[var(--text-muted)]">
          <PremiumBadge className="mr-1" /> A title line or summary just for this resume comes with
          Candidate Premium; the preview shows it now.
        </p>
      )}
    </div>
  );
}
