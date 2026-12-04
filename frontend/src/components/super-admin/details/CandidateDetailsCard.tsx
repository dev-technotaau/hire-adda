'use client';

import { ClipboardList } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import {
  CAREER_BREAK_TYPE_LABELS,
  DISABILITY_TYPE_LABELS,
  DRIVING_LICENSE_TYPE_LABELS,
  EDUCATION_LEVEL_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  FUNCTIONAL_AREA_LABELS,
  GENDER_LABELS,
  JOB_TYPE_LABELS,
  MARITAL_STATUS_LABELS,
  OPEN_TO_WORK_LABELS,
  RESERVATION_CATEGORY_LABELS,
  SALARY_CURRENCY_LABELS,
  SHIFT_TYPE_LABELS,
  SPECIFIC_DEGREE_LABELS,
  VEHICLE_TYPE_LABELS,
  WORK_MODE_LABELS,
  WORK_STATUS_LABELS,
} from '@/constants/enums';
import type { CandidateProfile } from '@/types/candidate';
import DetailsCard, {
  detailDate,
  detailLabel,
  detailLink,
  detailList,
  detailMoney,
  detailNumber,
  detailYesNo,
  type DetailGroup,
} from './DetailsCard';
import { benefitName, cleanPreferredBenefits } from '@/lib/benefits-catalog';

/** Whole years since a date of birth; null when there is none. */
function ageOf(dob: string | null | undefined) {
  if (!dob) return null;
  const born = new Date(dob);
  if (Number.isNaN(born.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - born.getFullYear();
  const m = now.getMonth() - born.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < born.getDate())) age -= 1;
  return age >= 0 ? age : null;
}

function months(total: number | null | undefined) {
  if (total === null || total === undefined) return null;
  const y = Math.floor(total / 12);
  const m = total % 12;
  const parts = [
    y ? `${y} year${y === 1 ? '' : 's'}` : '',
    m ? `${m} month${m === 1 ? '' : 's'}` : '',
  ];
  return parts.filter(Boolean).join(' ') || '0 months';
}

/** A profile boost: running until when, or when it ended. */
function boost(until: string | null | undefined) {
  if (!until) return null;
  const end = new Date(until);
  if (Number.isNaN(end.getTime())) return null;
  return end.getTime() > Date.now()
    ? `Active until ${detailDate(end, true)}`
    : `Ended ${detailDate(end, true)}`;
}

/** How many entries a profile section holds ("Not provided" when none). */
function entries(list: ReadonlyArray<unknown> | null | undefined) {
  const n = list?.length ?? 0;
  return n ? `${n} ${n === 1 ? 'entry' : 'entries'}` : null;
}

/**
 * Every field of a candidate's profile on the super admin's user page
 * (9 Nov 2026), grouped, with the empty ones marked. The Quick info card
 * beside it keeps the six it edits (headline, company, role, experience,
 * expected salary, notice period); the list sections (education,
 * experience…) keep their own cards, and are counted here.
 *
 * The passport number stays masked, as it was.
 */
export default function CandidateDetailsCard({ profile }: { profile: CandidateProfile }) {
  const age = ageOf(profile.dob ?? profile.dateOfBirth);
  const dob = detailDate(profile.dob ?? profile.dateOfBirth);
  const currency = profile.salaryCurrency || 'INR';
  const expected =
    profile.expectedSalaryMin != null || profile.expectedSalaryMax != null
      ? [
          detailMoney(profile.expectedSalaryMin, currency),
          detailMoney(profile.expectedSalaryMax, currency),
        ]
          .filter(Boolean)
          .join(' – ')
      : null;
  const disability = profile.isPhysicallyChallenged
    ? [
        'Yes',
        detailLabel(DISABILITY_TYPE_LABELS, profile.disabilityType),
        profile.disabilityPercentage != null ? `${profile.disabilityPercentage}%` : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : detailYesNo(profile.isPhysicallyChallenged);

  const groups: DetailGroup[] = [
    {
      title: 'About',
      rows: [
        { label: 'Bio', value: profile.bio, wide: true },
        { label: 'Pronouns', value: profile.pronouns },
      ],
    },
    {
      title: 'Personal',
      rows: [
        { label: 'Gender', value: detailLabel(GENDER_LABELS, profile.gender) },
        {
          label: 'Date of birth',
          value: dob ? `${dob}${age !== null ? ` (age ${age})` : ''}` : null,
        },
        {
          label: 'Marital status',
          value: detailLabel(MARITAL_STATUS_LABELS, profile.maritalStatus),
        },
        { label: 'Nationality', value: profile.nationality },
        { label: 'Hometown', value: profile.hometown },
        { label: 'Category', value: detailLabel(RESERVATION_CATEGORY_LABELS, profile.category) },
        { label: 'Person with disability', value: disability },
        { label: 'Veteran', value: detailYesNo(profile.isVeteran) },
      ],
    },
    {
      title: 'Contact',
      note: 'The account mobile and email are on the Account tab.',
      rows: [
        { label: 'Profile phone', value: profile.phone },
        { label: 'Alternate phone', value: profile.alternatePhone },
        { label: 'Alternate email', value: profile.alternateEmail },
        { label: 'Current location', value: profile.currentLocation },
      ],
    },
    {
      title: 'Address',
      rows: [
        { label: 'Address line 1', value: profile.addressLine1 },
        { label: 'Address line 2', value: profile.addressLine2 },
        { label: 'City', value: profile.city },
        { label: 'State', value: profile.state },
        { label: 'PIN code', value: profile.pincode },
        { label: 'Country', value: profile.country },
      ],
    },
    {
      title: 'Career',
      rows: [
        { label: 'Work status', value: detailLabel(WORK_STATUS_LABELS, profile.workStatus) },
        { label: 'Open to work', value: detailLabel(OPEN_TO_WORK_LABELS, profile.openToWork) },
        {
          label: 'Experience level',
          value: detailLabel(EXPERIENCE_LEVEL_LABELS, profile.experienceLevel),
        },
        { label: 'Total experience', value: months(profile.totalExperienceMonths) },
        { label: 'Industry', value: profile.currentIndustry },
        { label: 'Department', value: profile.currentDepartment },
        {
          label: 'Functional area',
          value: detailLabel(FUNCTIONAL_AREA_LABELS, profile.functionalArea),
        },
        { label: 'Serving notice period', value: detailYesNo(profile.servingNoticePeriod) },
        // Serving notice's last day (STAGE-FEATURES E4, 27 Nov 2026)
        { label: 'Last working day', value: detailDate(profile.lastWorkingDay ?? null) },
        { label: 'Available from', value: detailDate(profile.dateOfAvailability) },
        {
          label: 'Career break',
          value: profile.hasCareerBreak
            ? ['Yes', detailLabel(CAREER_BREAK_TYPE_LABELS, profile.careerBreakType)]
                .filter(Boolean)
                .join(' · ')
            : detailYesNo(profile.hasCareerBreak),
        },
        ...(profile.hasCareerBreak
          ? [{ label: 'Career break reason', value: profile.careerBreakReason, wide: true }]
          : []),
      ],
    },
    {
      title: 'Salary',
      rows: [
        { label: 'Current salary', value: detailMoney(profile.currSalary, currency) },
        { label: 'Expected salary', value: expected },
        { label: 'Currency', value: detailLabel(SALARY_CURRENCY_LABELS, profile.salaryCurrency) },
      ],
    },
    {
      title: 'Job preferences',
      rows: [
        {
          label: 'Job types',
          value: detailList(profile.preferredJobType ?? profile.preferredJobTypes, JOB_TYPE_LABELS),
        },
        {
          label: 'Work modes',
          value: detailList(
            profile.preferredWorkMode ?? profile.preferredWorkModes,
            WORK_MODE_LABELS,
          ),
        },
        { label: 'Shift', value: detailLabel(SHIFT_TYPE_LABELS, profile.preferredShift) },
        { label: 'Preferred locations', value: detailList(profile.preferredLocations) },
        { label: 'Preferred industries', value: detailList(profile.preferredIndustries) },
        { label: 'Preferred roles', value: detailList(profile.preferredRoleCategories) },
        // The benefits that matter to them (28 Nov 2026, D12)
        {
          label: 'Benefits that matter to them',
          value: detailList(
            cleanPreferredBenefits(profile.preferredBenefits).map((key) => benefitName({ key })),
          ),
        },
        { label: 'Willing to relocate', value: detailYesNo(profile.willingToRelocate) },
        {
          label: 'Willing to travel',
          value: detailNumber(profile.travelWillingnessPercent, '% of the time'),
        },
        {
          label: 'Hidden from these companies',
          wide: true,
          value: profile.blockedCompanies?.length ? (
            <span className="flex flex-wrap gap-1">
              {profile.blockedCompanies.map((company, i) => (
                <Badge key={`${company}-${i}`} variant="error" size="sm">
                  {company}
                </Badge>
              ))}
            </span>
          ) : null,
        },
      ],
    },
    {
      title: 'Education',
      rows: [
        {
          label: 'Highest education',
          value: detailLabel(EDUCATION_LEVEL_LABELS, profile.highestEducationLevel),
        },
        {
          label: 'Highest degree',
          value: detailLabel(SPECIFIC_DEGREE_LABELS, profile.highestDegree),
        },
      ],
    },
    {
      title: 'Work authorisation and travel',
      rows: [
        { label: 'Visa status', value: profile.visaStatus },
        { label: 'Work permit', value: profile.workPermitStatus },
        {
          label: 'Passport',
          value: profile.passportNumber ? `XXX-XXXX-${profile.passportNumber.slice(-4)}` : null,
        },
        { label: 'Passport expiry', value: detailDate(profile.passportExpiryDate) },
        { label: 'Driving licence', value: detailYesNo(profile.hasDrivingLicense) },
        {
          label: 'Licence type',
          value: detailLabel(DRIVING_LICENSE_TYPE_LABELS, profile.drivingLicenseType),
        },
        { label: 'Own vehicle', value: detailYesNo(profile.ownVehicle) },
        { label: 'Vehicle types', value: detailList(profile.vehicleTypes, VEHICLE_TYPE_LABELS) },
      ],
    },
    {
      title: 'Online profiles',
      rows: [
        { label: 'LinkedIn', value: detailLink(profile.linkedinProfile ?? profile.linkedinUrl) },
        { label: 'GitHub', value: detailLink(profile.githubProfile ?? profile.githubUrl) },
        { label: 'Portfolio', value: detailLink(profile.portfolioUrl) },
        { label: 'Stack Overflow', value: detailLink(profile.stackOverflowProfile) },
        { label: 'X (Twitter)', value: detailLink(profile.twitterProfile) },
        { label: 'Blog', value: detailLink(profile.personalBlogUrl) },
        { label: 'Dribbble', value: detailLink(profile.dribbbleProfile) },
        { label: 'Behance', value: detailLink(profile.behanceProfile) },
        { label: 'Medium', value: detailLink(profile.mediumProfile) },
        { label: 'YouTube', value: detailLink(profile.youtubeChannel) },
      ],
    },
    {
      title: 'Profile sections',
      note: 'Each filled section has its own card below.',
      rows: [
        { label: 'Skills', value: entries(profile.skills) },
        { label: 'IT skills', value: entries(profile.itSkills) },
        { label: 'Skills with proficiency', value: entries(profile.skillsWithProficiency) },
        { label: 'Languages', value: entries(profile.languages) },
        { label: 'Language proficiency', value: entries(profile.languageProficiency) },
        { label: 'Education', value: entries(profile.education) },
        { label: 'Experience', value: entries(profile.experience) },
        { label: 'Certifications', value: entries(profile.certifications) },
        { label: 'Projects', value: entries(profile.projects) },
        { label: 'Publications', value: entries(profile.publications) },
        { label: 'Patents', value: entries(profile.patents) },
        { label: 'Awards', value: entries(profile.awards) },
        { label: 'Courses', value: entries(profile.courses) },
        { label: 'Test scores', value: entries(profile.testScores) },
        { label: 'Volunteering', value: entries(profile.volunteerExperience) },
        { label: 'Memberships', value: entries(profile.professionalMemberships) },
        { label: 'References', value: entries(profile.references) },
        { label: 'Interests', value: entries(profile.interests) },
        { label: 'Hobbies', value: entries(profile.hobbies) },
      ],
    },
    {
      title: 'Media and record',
      rows: [
        { label: 'Video resume', value: detailLink(profile.videoResumeUrl, 'Open the video') },
        { label: 'Profile photo', value: detailLink(profile.profileImage, 'Open the photo') },
        { label: 'Profile boost', value: boost(profile.profileBoostActiveUntil) },
        // Candidate Premium's anonymous profile (STAGE-FEATURES EP4): staff see
        // everything either way; employers see a stand-in until they're accepted
        {
          label: 'Anonymous to employers',
          value: profile.anonymousToEmployers
            ? `Yes${profile.anonymousSince ? `, since ${detailDate(profile.anonymousSince)}` : ''}`
            : detailYesNo(profile.anonymousToEmployers ?? false),
        },
        { label: 'Profile created', value: detailDate(profile.createdAt, true) },
        { label: 'Last updated', value: detailDate(profile.updatedAt, true) },
      ],
    },
  ];

  return (
    <DetailsCard
      title="Profile details"
      icon={<ClipboardList className="h-5 w-5" />}
      description="Everything on the candidate's profile. Empty fields say Not provided."
      groups={groups}
    />
  );
}
