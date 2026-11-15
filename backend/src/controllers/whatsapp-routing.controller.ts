import type { Request, Response, NextFunction } from 'express';
import * as routing from '../services/whatsapp-routing.service';

/**
 * Agents, routing rules and the wallboard (whatsapp-routing.service). The SLA
 * and routing switches themselves are WhatsApp settings (PATCH /settings).
 */

/** GET /routing/agents — everyone chats can be assigned to, with their status and open chats. */
export const listAgents = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await routing.listAgents() });
  } catch (e) {
    next(e);
  }
};

/** PATCH /routing/agents/me — whether I take chats now. */
export const setMyStatus = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await routing.setMyStatus(req.user!.id, req.body.status) });
  } catch (e) {
    next(e);
  }
};

/** PATCH /routing/agents/:id — a manager setting an agent's cap, languages, labels, role, status. */
export const updateAgent = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await routing.updateAgent(String(req.params.id), req.body) });
  } catch (e) {
    next(e);
  }
};

/** GET /routing/rules */
export const listRules = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await routing.listRules() });
  } catch (e) {
    next(e);
  }
};

/** POST /routing/rules */
export const createRule = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(201).json({ success: true, data: await routing.createRule(req.body) });
  } catch (e) {
    next(e);
  }
};

/** PATCH /routing/rules/:id */
export const updateRule = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await routing.updateRule(String(req.params.id), req.body) });
  } catch (e) {
    next(e);
  }
};

/** DELETE /routing/rules/:id */
export const deleteRule = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await routing.deleteRule(String(req.params.id)) });
  } catch (e) {
    next(e);
  }
};

/** GET /routing/wallboard — the queue now: who waits, for how long, who is free. */
/** GET /routing/sla-clock — the reply targets, for the inbox's timers */
export const slaClock = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await routing.slaClock() });
  } catch (e) {
    next(e);
  }
};

export const wallboard = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await routing.wallboard() });
  } catch (e) {
    next(e);
  }
};
