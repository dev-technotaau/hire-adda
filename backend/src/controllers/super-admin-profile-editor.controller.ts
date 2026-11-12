import type { NextFunction, Request, Response } from 'express';
import { Role } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';
import { hasPermission } from '../middleware/require-permission';
import { candidateService } from '../services/candidate.service';
import { employerService } from '../services/employer.service';
import {
  addOfficePhoto,
  listOfficePhotos,
  removeOfficePhoto,
  reorderOfficePhotos,
  updateOfficePhoto,
} from '../services/company-office-photos.service';

/**
 * Staff editing a candidate's profile, or an employer's company profile,
 * with everything the person can edit on their own page (12 Nov 2026).
 *
 * Every handler calls the service the person's own page uses (PUT
 * /candidates/me, PUT /employers/me, their resume, photo, logo and cover
 * routes), so the same rules apply: validation, canonical spellings, the
 * company identity checks and the verified badge, search reindexing. Until
 * then staff could change a subset of the fields (PATCH
 * …/candidate-profile and …/company-profile, kept as they were).
 *
 * Private contact fields (`users.candidates.profile.contact`,
 * `users.employers.company.contact`): staff without the permission don't
 * get them, and what they send for them is ignored, so a save from a form
 * that never showed them can't blank them.
 */

/** A candidate's private contact fields on CandidateProfile */
const CANDIDATE_CONTACT_FIELDS = ['phone', 'alternatePhone', 'alternateEmail'];
/** An employer's private contact fields on CompanyProfile */
const COMPANY_CONTACT_FIELDS = ['contactEmail', 'contactPhone'];

const RESUME_TYPES = ['uploaded', 'generated', 'both'] as const;
type ResumeType = (typeof RESUME_TYPES)[number];

/** The account in the address, which must have `role` (staff accounts never get this far: denyAdminTargets). */
async function subject(req: Request, role: Role): Promise<string> {
  const id = req.params.id as string;
  const user = await prisma.user.findUnique({ where: { id }, select: { role: true } });
  if (!user) throw new AppError('User not found', 404);
  if (user.role !== role) {
    throw new AppError(
      role === Role.CANDIDATE
        ? 'This account is not a candidate'
        : 'This account is not an employer',
      400,
      'WRONG_ACCOUNT_TYPE'
    );
  }
  return id;
}

function withoutKeys<T extends object>(value: T, keys: string[]): T {
  const copy = { ...(value as Record<string, unknown>) };
  for (const key of keys) delete copy[key];
  return copy as T;
}

/** The profile as this staff member may see it: no account email or contact fields without the permission. */
function visibleProfile<T extends object>(
  profile: T,
  contactFields: string[],
  contact: boolean
): T {
  if (contact) return profile;
  const out = withoutKeys(profile, contactFields) as Record<string, unknown>;
  const user = out.user as Record<string, unknown> | undefined;
  if (user && typeof user === 'object') out.user = withoutKeys(user, ['email']);
  return out as T;
}

// ── Candidate ──────────────────────────────────────────────────────────

export const getCandidateProfile = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = await subject(req, Role.CANDIDATE);
    const contact = await hasPermission(req, 'users.candidates.profile.contact');
    const profile = await candidateService.getProfile(userId);
    res.status(200).json({
      status: 'success',
      data: visibleProfile(profile, CANDIDATE_CONTACT_FIELDS, contact),
      meta: { contactHidden: !contact },
    });
  } catch (error) {
    next(error);
  }
};

export const updateCandidateProfile = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = await subject(req, Role.CANDIDATE);
    const contact = await hasPermission(req, 'users.candidates.profile.contact');
    const input = contact ? req.body : withoutKeys(req.body, CANDIDATE_CONTACT_FIELDS);
    await candidateService.updateProfile(userId, input);
    // Read back through getProfile: updateProfile's own result carries the
    // whole User row (password hash, secrets), which staff must never get
    const profile = await candidateService.getProfile(userId);
    res.status(200).json({
      status: 'success',
      data: visibleProfile(profile, CANDIDATE_CONTACT_FIELDS, contact),
    });
  } catch (error) {
    next(error);
  }
};

export const uploadCandidateResume = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = await subject(req, Role.CANDIDATE);
    if (!req.file) throw new AppError('No file uploaded', 400);
    const profile = await candidateService.uploadResume(userId, req.file);
    res.status(200).json({
      status: 'success',
      message: 'Resume uploaded successfully',
      data: {
        resume: profile.resume,
        resumeOriginalName: profile.resumeOriginalName,
        resumeSize: profile.resumeSize,
        resumeMimeType: profile.resumeMimeType,
        resumeUploadedAt: profile.resumeUploadedAt,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const deleteCandidateResume = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = await subject(req, Role.CANDIDATE);
    const type = ((req.query.type as string) || 'both') as ResumeType;
    if (!RESUME_TYPES.includes(type)) {
      throw new AppError('Invalid resume type. Must be: uploaded, generated, or both', 400);
    }
    await candidateService.deleteResume(userId, type);
    res.status(200).json({ status: 'success', message: 'Resume deleted successfully' });
  } catch (error) {
    next(error);
  }
};

export const uploadCandidatePhoto = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = await subject(req, Role.CANDIDATE);
    if (!req.file) throw new AppError('No file uploaded', 400);
    const profile = await candidateService.uploadProfileImage(userId, req.file);
    res.status(200).json({
      status: 'success',
      message: 'Profile photo updated',
      data: { url: profile.profileImage ?? null },
    });
  } catch (error) {
    next(error);
  }
};

export const removeCandidatePhoto = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = await subject(req, Role.CANDIDATE);
    await candidateService.removeProfileImage(userId);
    res.status(200).json({ status: 'success', message: 'Profile photo removed' });
  } catch (error) {
    next(error);
  }
};

// ── Employer ───────────────────────────────────────────────────────────

export const getCompanyProfile = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = await subject(req, Role.EMPLOYER);
    const contact = await hasPermission(req, 'users.employers.company.contact');
    const profile = await employerService.getProfile(userId);
    res.status(200).json({
      status: 'success',
      data: visibleProfile(profile, COMPANY_CONTACT_FIELDS, contact),
      meta: { contactHidden: !contact },
    });
  } catch (error) {
    next(error);
  }
};

export const updateCompanyProfile = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = await subject(req, Role.EMPLOYER);
    const contact = await hasPermission(req, 'users.employers.company.contact');
    const input = contact ? req.body : withoutKeys(req.body, COMPANY_CONTACT_FIELDS);
    await employerService.updateProfile(userId, input);
    // Read back through getProfile, which selects only the account's safe fields
    const profile = await employerService.getProfile(userId);
    res.status(200).json({
      status: 'success',
      data: visibleProfile(profile, COMPANY_CONTACT_FIELDS, contact),
    });
  } catch (error) {
    next(error);
  }
};

export const uploadCompanyLogo = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = await subject(req, Role.EMPLOYER);
    if (!req.file) throw new AppError('No file uploaded', 400);
    const profile = await employerService.uploadLogo(userId, req.file);
    res.status(200).json({
      status: 'success',
      message: 'Logo uploaded successfully',
      data: { logo: profile.logo ?? null },
    });
  } catch (error) {
    next(error);
  }
};

export const removeCompanyLogo = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = await subject(req, Role.EMPLOYER);
    await employerService.removeLogo(userId);
    res.status(200).json({ status: 'success', message: 'Logo removed' });
  } catch (error) {
    next(error);
  }
};

export const uploadCompanyCover = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = await subject(req, Role.EMPLOYER);
    if (!req.file) throw new AppError('No file uploaded', 400);
    const coverImage = await employerService.uploadCoverImage(userId, req.file);
    res.status(200).json({
      status: 'success',
      message: 'Cover image uploaded successfully',
      data: { coverImage },
    });
  } catch (error) {
    next(error);
  }
};

// Office photos, as the employer's own Company profile → Office Photos
// manages them (services/company-office-photos.service.ts, 12 Nov 2026)

export const listCompanyOfficePhotos = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = await subject(req, Role.EMPLOYER);
    res.status(200).json({ status: 'success', data: await listOfficePhotos(userId) });
  } catch (error) {
    next(error);
  }
};

export const addCompanyOfficePhoto = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = await subject(req, Role.EMPLOYER);
    const data = await addOfficePhoto(userId, req.file, {
      caption: req.body?.caption,
      location: req.body?.location,
    });
    res.status(201).json({ status: 'success', message: 'Photo added', data });
  } catch (error) {
    next(error);
  }
};

export const updateCompanyOfficePhoto = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = await subject(req, Role.EMPLOYER);
    const data = await updateOfficePhoto(userId, req.params.photoId as string, {
      caption: req.body?.caption,
      location: req.body?.location,
    });
    res.status(200).json({ status: 'success', message: 'Photo updated', data });
  } catch (error) {
    next(error);
  }
};

export const reorderCompanyOfficePhotos = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const userId = await subject(req, Role.EMPLOYER);
    const data = await reorderOfficePhotos(userId, req.body.ids as string[]);
    res.status(200).json({ status: 'success', message: 'Photos reordered', data });
  } catch (error) {
    next(error);
  }
};

export const removeCompanyOfficePhoto = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = await subject(req, Role.EMPLOYER);
    const data = await removeOfficePhoto(userId, req.params.photoId as string);
    res.status(200).json({ status: 'success', message: 'Photo removed', data });
  } catch (error) {
    next(error);
  }
};

export const removeCompanyCover = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = await subject(req, Role.EMPLOYER);
    await employerService.removeCoverImage(userId);
    res.status(200).json({ status: 'success', message: 'Cover image removed' });
  } catch (error) {
    next(error);
  }
};
