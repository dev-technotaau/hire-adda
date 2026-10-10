import type { Request, Response, NextFunction } from 'express';
import { sessionService } from '../services/session.service';
import { reauthMethods, sendReauthEmailCode, verifyReauth } from '../services/reauth.service';
import { AppError } from '../middleware/error';

export const listSessions = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const sessions = await sessionService.listActiveSessions(req.user.id);
    res.status(200).json({ status: 'success', data: sessions });
  } catch (error) {
    next(error);
  }
};

export const revokeSession = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    await sessionService.revokeSession(req.user.id, req.params.id as string);
    void sessionService.announceEnded({ sessionIds: [req.params.id as string] }, 'revoked');
    res.status(200).json({ status: 'success', message: 'Session revoked' });
  } catch (error) {
    next(error);
  }
};

/** How the signed-in user can confirm it's them before ending their other sessions. */
export const getReauthMethods = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    const methods = await reauthMethods(req.user.id);
    res.status(200).json({ status: 'success', data: { methods } });
  } catch (error) {
    next(error);
  }
};

/** Email a confirmation code (accounts with no password and no two-factor). */
export const sendReauthCode = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    await sendReauthEmailCode(req.user.id);
    res.status(200).json({ status: 'success', message: 'Code sent' });
  } catch (error) {
    next(error);
  }
};

export const revokeAllSessions = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) throw new AppError('Not authorized', 401);
    // Proof it's the owner first: someone who has taken over one session
    // mustn't be able to sign the owner out everywhere else.
    await verifyReauth(req.user.id, req.body);
    // Exclude current session so the user stays logged in
    const ended = await sessionService.revokeAllSessions(req.user.id, req.user.sessionId);
    void sessionService.announceEnded({ sessionIds: ended }, 'revoked');
    res.status(200).json({ status: 'success', message: 'All other sessions revoked' });
  } catch (error) {
    next(error);
  }
};
