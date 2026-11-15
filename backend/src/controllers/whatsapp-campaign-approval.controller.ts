import type { Request, Response, NextFunction } from 'express';
import * as approval from '../services/whatsapp-campaign-approval.service';

/** Broadcast approval: ask for it, and approve or turn it down. */

/** POST /campaigns/:id/approval/request */
export const request = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({
      success: true,
      data: await approval.requestApproval(
        String(req.params.id),
        req.user?.id ?? null,
        typeof req.body?.note === 'string' ? req.body.note : null
      ),
    });
  } catch (e) {
    next(e);
  }
};

/** POST /campaigns/:id/approval { approve, note } */
export const decide = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({
      success: true,
      data: await approval.decideApproval(String(req.params.id), req.body, req.user?.id ?? null, {
        // Hire Adda's super admin has the last word (there is no such role in the module)
        mayApproveOwn: String(req.user?.role) === 'SUPER_ADMIN',
      }),
    });
  } catch (e) {
    next(e);
  }
};

/** GET /campaigns/:id/approval — whether it needs approval, and why */
export const need = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { prisma } = await import('../config/prisma');
    const campaign = await prisma.waCampaign.findUnique({ where: { id: String(req.params.id) } });
    if (!campaign) {
      res.status(404).json({ success: false, message: 'Campaign not found' });
      return;
    }
    res.json({ success: true, data: await approval.approvalNeed(campaign) });
  } catch (e) {
    next(e);
  }
};
