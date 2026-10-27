import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import * as macros from '../services/support-macro.service';
import * as automation from '../services/support-automation.service';
import { getSupportSettings, updateSupportSettings } from '../services/support-settings.service';
import { hasPermission } from '../middleware/require-permission';
import { AppError } from '../middleware/error';
import { SUPPORT_CATEGORIES } from '../config/support-categories';

/** Help desk configuration: canned replies, auto-reply rules, settings. */

// ── Canned replies ──

export const listMacros = async (req: Request, res: Response, next: NextFunction) => {
  try {
    // Managers see switched-off replies too; agents only the live library
    const includeInactive = await hasPermission(req, 'support.macros.manage');
    const items = await macros.listMacros({
      includeInactive,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
    });
    res.status(200).json({
      status: 'success',
      data: { items, placeholders: macros.PLACEHOLDERS },
    });
  } catch (error) {
    next(error);
  }
};

export const createMacro = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const macro = await macros.createMacro(req.body, req.user!.id);
    res.status(201).json({ status: 'success', data: macro });
  } catch (error) {
    next(error);
  }
};

export const updateMacro = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const macro = await macros.updateMacro(req.params.id as string, req.body, req.user!.id);
    res.status(200).json({ status: 'success', data: macro });
  } catch (error) {
    next(error);
  }
};

export const deleteMacro = async (req: Request, res: Response, next: NextFunction) => {
  try {
    await macros.deleteMacro(req.params.id as string);
    res.status(200).json({ status: 'success', message: 'Canned reply deleted' });
  } catch (error) {
    next(error);
  }
};

// ── Auto-reply rules ──

export const listRules = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const items = await automation.listRules();
    res.status(200).json({ status: 'success', data: { items, placeholders: macros.PLACEHOLDERS } });
  } catch (error) {
    next(error);
  }
};

export const createRule = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rule = await automation.createRule(req.body, req.user!.id);
    res.status(201).json({ status: 'success', data: rule });
  } catch (error) {
    next(error);
  }
};

export const updateRule = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rule = await automation.updateRule(req.params.id as string, req.body, req.user!.id);
    res.status(200).json({ status: 'success', data: rule });
  } catch (error) {
    next(error);
  }
};

export const deleteRule = async (req: Request, res: Response, next: NextFunction) => {
  try {
    await automation.deleteRule(req.params.id as string);
    res.status(200).json({ status: 'success', message: 'Rule deleted' });
  } catch (error) {
    next(error);
  }
};

// ── Settings ──

export const getSettings = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const settings = await getSupportSettings({ fresh: true });
    res.status(200).json({
      status: 'success',
      data: {
        settings,
        categories: Object.entries(SUPPORT_CATEGORIES).map(([value, def]) => ({ value, ...def })),
      },
    });
  } catch (error) {
    next(error);
  }
};

export const updateSettings = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const settings = await updateSupportSettings(req.body, req.user!.id);
    res.status(200).json({ status: 'success', data: { settings } });
  } catch (error) {
    if (error instanceof ZodError) {
      const err = new AppError(
        'Some settings are not valid',
        400,
        'VALIDATION_ERROR'
      ) as AppError & {
        details?: unknown;
      };
      err.details = error.issues.map((i) => ({
        field: i.path.join('.'),
        message: i.message,
        code: i.code,
      }));
      return next(err);
    }
    next(error);
  }
};
