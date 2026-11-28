import type { Request, Response, NextFunction } from 'express';
import { savedCandidateService } from '../services/saved-candidate.service';
import { AppError } from '../middleware/error';

// ===============================
// Toggle Save Candidate
// ===============================
export const toggleSave = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const candidateId = req.params.id as string;
    const { notes } = req.body;

    const result = await savedCandidateService.toggleSaveCandidate(req.user.id, candidateId, notes);

    res.status(200).json({
      status: 'success',
      message: result.saved ? 'Candidate saved' : 'Candidate unsaved',
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Save Many Candidates
// ===============================
export const bulkSave = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const { candidateIds } = req.body as { candidateIds: string[] };
    const result = await savedCandidateService.saveCandidates(req.user.id, candidateIds);

    res.status(200).json({
      status: 'success',
      message: `${result.saved} candidate${result.saved === 1 ? '' : 's'} saved`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Remove Many Saved Candidates
// ===============================
export const bulkRemove = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const { candidateIds } = req.body as { candidateIds: string[] };
    const result = await savedCandidateService.removeSavedCandidates(req.user.id, candidateIds);

    res.status(200).json({
      status: 'success',
      message: `${result.removed} candidate${result.removed === 1 ? '' : 's'} removed from saved`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// List Saved Candidates
// ===============================
export const listSaved = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const page = req.query.page ? Number(req.query.page) : 1;
    const limit = req.query.limit ? Number(req.query.limit) : 20;

    const result = await savedCandidateService.getSavedCandidates(req.user.id, page, limit);

    // Flatten SavedCandidate → CandidateProfile shape for frontend
    const items = result.savedCandidates.map((sc: any) => ({
      ...(sc.candidate?.candidateProfile || {}),
      id: sc.candidateId,
      user: {
        id: sc.candidate?.id,
        firstName: sc.candidate?.firstName,
        lastName: sc.candidate?.lastName,
        email: sc.candidate?.email,
        avatar: sc.candidate?.avatar,
        isEmailVerified: sc.candidate?.isEmailVerified ?? false,
        isMobileVerified: sc.candidate?.isMobileVerified ?? false,
        isWhatsappVerified: sc.candidate?.isWhatsappVerified ?? false,
        mobileNumber: sc.candidate?.mobileNumber ?? null,
        whatsappNumber: sc.candidate?.whatsappNumber ?? null,
        lastActiveAt: sc.candidate?.lastActiveAt ?? null,
      },
      savedAt: sc.savedAt,
      notes: sc.notes,
      contactUnlocked: sc.contactUnlocked ?? false,
      // Anonymous to this company (anonymous-profile.service.ts): the stand-in
      // is already in the names above; the request to connect so far
      ...(sc.anonymous && { anonymous: sc.anonymous, connect: sc.connect ?? null }),
    }));

    res.status(200).json({
      status: 'success',
      data: {
        items,
        total: result.total,
        page: result.page,
        limit: result.limit,
        totalPages: result.totalPages,
        hasMore: result.hasMore,
      },
    });
  } catch (error) {
    next(error);
  }
};

// ===============================
// Update Notes on Saved Candidate
// ===============================
export const updateNotes = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      throw new AppError('Not authorized', 401);
    }

    const candidateId = req.params.id as string;
    const { notes } = req.body;

    const updated = await savedCandidateService.updateNotes(req.user.id, candidateId, notes);

    res.status(200).json({
      status: 'success',
      message: 'Notes updated successfully',
      data: { savedCandidate: updated },
    });
  } catch (error) {
    next(error);
  }
};
