import type { CandidateProfile, UpdateCandidateRequest } from '@/types/candidate';
import { cleanPreferredBenefits } from '@/lib/benefits-catalog';

/**
 * The candidate profile editor's form and what saving it sends. Shared by
 * the candidate's own profile page and the staff editor
 * (super-admin/users/[id]/candidate-profile), so both edit every field the
 * same way.
 */

/** The form for a saved profile: every field the profile page edits. */
export function candidateProfileToForm(profile: CandidateProfile): UpdateCandidateRequest {
  return {
    firstName: profile.user?.firstName || '',
    lastName: profile.user?.lastName || '',
    headline: profile.headline || '',
    pronouns: profile.pronouns || '',
    gender: profile.gender || undefined,
    dob: profile.dob || '',
    maritalStatus: profile.maritalStatus || undefined,
    nationality: profile.nationality || '',
    hometown: profile.hometown || '',
    category: profile.category || undefined,
    bio: profile.bio || '',
    videoResumeUrl: profile.videoResumeUrl || '',
    addressLine1: profile.addressLine1 || '',
    addressLine2: profile.addressLine2 || '',
    city: profile.city || '',
    state: profile.state || '',
    pincode: profile.pincode || '',
    country: profile.country || 'India',
    currentLocation: profile.currentLocation || '',
    preferredLocations: profile.preferredLocations || [],
    phone: profile.phone || '',
    alternatePhone: profile.alternatePhone || '',
    alternateEmail: profile.alternateEmail || '',
    experienceYears: profile.experienceYears || 0,
    totalExperienceMonths: profile.totalExperienceMonths || undefined,
    experienceLevel: profile.experienceLevel || undefined,
    currentCompany: profile.currentCompany || '',
    currentRole: profile.currentRole || '',
    currentIndustry: profile.currentIndustry || '',
    currentDepartment: profile.currentDepartment || '',
    functionalArea: profile.functionalArea || '',
    currSalary: profile.currSalary != null ? Number(profile.currSalary) : undefined,
    expectedSalaryMin:
      profile.expectedSalaryMin != null ? Number(profile.expectedSalaryMin) : undefined,
    expectedSalaryMax:
      profile.expectedSalaryMax != null ? Number(profile.expectedSalaryMax) : undefined,
    salaryCurrency: profile.salaryCurrency || 'INR',
    noticePeriod: profile.noticePeriod || undefined,
    servingNoticePeriod: profile.servingNoticePeriod || false,
    lastWorkingDay: profile.lastWorkingDay ? String(profile.lastWorkingDay).slice(0, 10) : '',
    workStatus: profile.workStatus || undefined,
    hasCareerBreak: profile.hasCareerBreak || false,
    careerBreakType: profile.careerBreakType || undefined,
    careerBreakReason: profile.careerBreakReason || '',
    openToWork: profile.openToWork || undefined,
    preferredJobType: profile.preferredJobType || [],
    preferredWorkMode: profile.preferredWorkMode || [],
    preferredShift: profile.preferredShift || undefined,
    preferredIndustries: profile.preferredIndustries || [],
    preferredRoleCategories: profile.preferredRoleCategories || [],
    // The benefits that matter to them (28 Nov 2026, D12)
    preferredBenefits: cleanPreferredBenefits(profile.preferredBenefits),
    dateOfAvailability: profile.dateOfAvailability || '',
    willingToRelocate: profile.willingToRelocate || false,
    travelWillingnessPercent: profile.travelWillingnessPercent || undefined,
    highestEducationLevel: profile.highestEducationLevel || undefined,
    highestDegree: profile.highestDegree || undefined,
    visaStatus: profile.visaStatus || '',
    workPermitStatus: profile.workPermitStatus || '',
    passportNumber: profile.passportNumber || '',
    passportExpiryDate: profile.passportExpiryDate || '',
    hasDrivingLicense: profile.hasDrivingLicense || false,
    drivingLicenseType: profile.drivingLicenseType || undefined,
    ownVehicle: profile.ownVehicle || false,
    // Saved choices load back (12 Nov 2026: they looked unset on reopening)
    vehicleTypes: profile.vehicleTypes || [],
    isVeteran: profile.isVeteran || false,
    blockedCompanies: profile.blockedCompanies || [],
    skills: profile.skills || [],
    itSkills: profile.itSkills || [],
    education: profile.education || [],
    experience: profile.experience || [],
    certifications: profile.certifications || [],
    projects: profile.projects || [],
    publications: profile.publications || [],
    patents: profile.patents || [],
    awards: profile.awards || [],
    volunteerExperience: profile.volunteerExperience || [],
    professionalMemberships: profile.professionalMemberships || [],
    courses: profile.courses || [],
    testScores: profile.testScores || [],
    references: profile.references || [],
    languageProficiency: profile.languageProficiency || [],
    skillsWithProficiency: profile.skillsWithProficiency || [],
    interests: profile.interests || [],
    hobbies: profile.hobbies || [],
    languages: profile.languages || [],
    isPhysicallyChallenged: profile.isPhysicallyChallenged || false,
    disabilityType: profile.disabilityType || undefined,
    disabilityPercentage: profile.disabilityPercentage || undefined,
    githubProfile: profile.githubProfile || '',
    linkedinProfile: profile.linkedinProfile || '',
    portfolioUrl: profile.portfolioUrl || '',
    stackOverflowProfile: profile.stackOverflowProfile || '',
    twitterProfile: profile.twitterProfile || '',
    personalBlogUrl: profile.personalBlogUrl || '',
    dribbbleProfile: profile.dribbbleProfile || '',
    behanceProfile: profile.behanceProfile || '',
    mediumProfile: profile.mediumProfile || '',
    youtubeChannel: profile.youtubeChannel || '',
  };
}

/**
 * What a save sends for the form: the profile fields, with dates as ISO
 * strings and money as numbers. The name lives on the account, which the
 * caller saves separately.
 */
export function candidateProfilePayload(data: UpdateCandidateRequest): UpdateCandidateRequest {
  const profileFields: UpdateCandidateRequest = { ...data };
  delete profileFields.firstName;
  delete profileFields.lastName;
  return {
    ...profileFields,
    dob: data.dob ? new Date(data.dob).toISOString() : undefined,
    dateOfAvailability: data.dateOfAvailability
      ? new Date(data.dateOfAvailability).toISOString()
      : undefined,
    // Serving notice's last day (STAGE-FEATURES E4): a day, cleared when emptied or no longer serving
    lastWorkingDay:
      data.servingNoticePeriod && data.lastWorkingDay
        ? String(data.lastWorkingDay).slice(0, 10)
        : data.servingNoticePeriod === false || data.lastWorkingDay === ''
          ? null
          : undefined,
    passportExpiryDate: data.passportExpiryDate
      ? new Date(data.passportExpiryDate).toISOString()
      : undefined,
    // Prisma Decimal fields serialize as strings — coerce back to numbers for Zod
    currSalary: profileFields.currSalary != null ? Number(profileFields.currSalary) : undefined,
    expectedSalaryMin:
      profileFields.expectedSalaryMin != null ? Number(profileFields.expectedSalaryMin) : undefined,
    expectedSalaryMax:
      profileFields.expectedSalaryMax != null ? Number(profileFields.expectedSalaryMax) : undefined,
  };
}
