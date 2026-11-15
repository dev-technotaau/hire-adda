import type { Request, Response, NextFunction } from 'express';
import * as flowService from '../services/whatsapp-flow.service';
import { AppError } from '../middleware/error';

/**
 * WhatsApp Flows management.
 *
 * Sending a flow already worked; everything around it did not. Without these
 * routes an operator had to author in Meta's Flow Builder and copy ids across by
 * hand, with no local record of which flows existed or what state they were in.
 */

export const list = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.json({ success: true, data: await flowService.listFlows() });
  } catch (e) {
    next(e);
  }
};

export const get = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.json({ success: true, data: await flowService.getFlow(String(req.params.id)) });
  } catch (e) {
    next(e);
  }
};

export const sync = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.json({ success: true, data: await flowService.syncFlows() });
  } catch (e) {
    next(e);
  }
};

export const create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const flow = await flowService.createFlow({
      name: String(req.body.name),
      categories: req.body.categories as string[],
      endpointUri: req.body.endpointUri ? String(req.body.endpointUri) : undefined,
    });
    res.status(201).json({ success: true, data: flow });
  } catch (e) {
    next(e);
  }
};

/** The ready-made forms the Flows page can create (whatsapp-flow-sources). */
export const dataSources = async (
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { flowDataSourceList } = await import('../services/whatsapp-flow-sources');
    res.json({
      success: true,
      data: { sources: flowDataSourceList(), endpointUri: flowService.flowsEndpointUri() },
    });
  } catch (e) {
    next(e);
  }
};

/** Create a ready-made form on Meta (DRAFT, with its design uploaded). */
export const createFromSource = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const flow = await flowService.createFlowFromSource({
      source: req.body.source,
      name: typeof req.body.name === 'string' ? req.body.name : null,
    });
    res.status(201).json({ success: true, data: flow });
  } catch (e) {
    next(e);
  }
};

/** Upload a ready-made form's design to its draft again. */
export const uploadSourceDesign = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    res.json({ success: true, data: await flowService.uploadSourceDesign(String(req.params.id)) });
  } catch (e) {
    next(e);
  }
};

export const updateJson = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const flow = await flowService.updateFlowJson(String(req.params.id), req.body.flowJson);
    res.json({ success: true, data: flow });
  } catch (e) {
    next(e);
  }
};

/** A flow's name, categories or data endpoint, on Meta and here. */
export const update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const flow = await flowService.updateFlowMeta(String(req.params.id), {
      ...(req.body.name !== undefined ? { name: String(req.body.name) } : {}),
      ...(req.body.categories !== undefined ? { categories: req.body.categories as string[] } : {}),
      ...(req.body.endpointUri !== undefined ? { endpointUri: String(req.body.endpointUri) } : {}),
    });
    res.json({ success: true, data: flow });
  } catch (e) {
    next(e);
  }
};

/** Duplicate a flow as a new draft: Meta copies its design. */
export const clone = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const flow = await flowService.cloneFlow(String(req.params.id), {
      name: String(req.body.name),
    });
    res.status(201).json({ success: true, data: flow });
  } catch (e) {
    next(e);
  }
};

/** The design for the editor: a draft's as Meta holds it now. */
export const design = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.json({ success: true, data: await flowService.getFlowDesign(String(req.params.id)) });
  } catch (e) {
    next(e);
  }
};

/** Sends, completion, the daily trend and Meta's health; `?days=` 7, 30 or 90. */
export const analytics = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const asked = Number(req.query.days);
    const days = (flowService.FLOW_ANALYTICS_WINDOWS as readonly number[]).includes(asked)
      ? asked
      : 30;
    res.json({
      success: true,
      data: await flowService.getFlowAnalytics(String(req.params.id), days),
    });
  } catch (e) {
    next(e);
  }
};

/** Publish. One-way: a published flow can be deprecated, never returned to draft. */
export const publish = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.json({ success: true, data: await flowService.publishFlow(String(req.params.id)) });
  } catch (e) {
    next(e);
  }
};

export const deprecate = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.json({ success: true, data: await flowService.deprecateFlow(String(req.params.id)) });
  } catch (e) {
    next(e);
  }
};

export const remove = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.json({ success: true, data: await flowService.deleteFlow(String(req.params.id)) });
  } catch (e) {
    next(e);
  }
};

/** Short-lived web preview so a flow can be reviewed without sending it to anyone. */
export const preview = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.json({ success: true, data: await flowService.getFlowPreview(String(req.params.id)) });
  } catch (e) {
    next(e);
  }
};

/** A `from`/`to` query value as a date; absent is fine, unreadable is refused. */
function dateQuery(value: unknown, name: string): Date | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new AppError(`"${name}" must be a date`, 400, 'WA_FLOW_FILTER_INVALID');
  }
  return date;
}

/**
 * Submissions — the answers customers actually filled in, readable, newest
 * first. `?flow=` narrows to one flow (or `none`: the ones no flow could be
 * matched to), `?from=`/`?to=` to when they were sent.
 */
export const responses = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const page = parseInt(String(req.query.page ?? '1'), 10) || 1;
    const limit = Math.min(100, parseInt(String(req.query.limit ?? '20'), 10) || 20);
    const flow = req.params.id
      ? String(req.params.id)
      : typeof req.query.flow === 'string'
        ? req.query.flow.trim()
        : '';
    if (flow && flow !== 'none' && !/^[A-Za-z0-9-]{8,64}$/.test(flow)) {
      throw new AppError('Unknown flow', 400, 'WA_FLOW_FILTER_INVALID');
    }
    res.json({
      success: true,
      data: await flowService.listFlowResponses({
        flow: flow || undefined,
        from: dateQuery(req.query.from, 'from'),
        to: dateQuery(req.query.to, 'to'),
        page,
        limit,
      }),
    });
  } catch (e) {
    next(e);
  }
};
