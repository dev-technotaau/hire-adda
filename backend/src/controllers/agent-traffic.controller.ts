/**
 * AI agent traffic (11 Dec 2026): the website's batches of agent events in
 * (POST /internal/agent-events), and the super-admin AI agents dashboard's
 * reports out (/super-admin/ai-agents). src/agent-traffic holds the rules.
 */
import type { NextFunction, Request, Response } from 'express';
import { ingestAgentEvents } from '../agent-traffic/ingest';
import {
  agentsReport,
  agentTrafficQuerySchema,
  agentTrafficScopeOf,
  discoveryReport,
  eventsExport,
  eventsList,
  liveReport,
  markdownReport,
  mcpReport,
  overviewReport,
  searchReport,
} from '../agent-traffic/report';

/** POST /internal/agent-events: a batch from the website's server (202, with what was kept) */
export async function ingest(req: Request, res: Response, next: NextFunction) {
  try {
    const { events } = req.body as { events: unknown[] };
    res.status(202).json({ status: 'success', data: await ingestAgentEvents(events) });
  } catch (error) {
    next(error);
  }
}

const scope = (req: Request) => agentTrafficScopeOf(agentTrafficQuerySchema.parse(req.query));

const send =
  <T>(report: (req: Request) => Promise<T>) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.status(200).json({ status: 'success', data: await report(req) });
    } catch (error) {
      next(error);
    }
  };

/** GET /super-admin/ai-agents/overview */
export const overview = send((req) => overviewReport(scope(req)));
/** GET /super-admin/ai-agents/search */
export const search = send((req) => searchReport(scope(req)));
/** GET /super-admin/ai-agents/markdown */
export const markdown = send((req) => markdownReport(scope(req)));
/** GET /super-admin/ai-agents/mcp */
export const mcp = send((req) => mcpReport(scope(req)));
/** GET /super-admin/ai-agents/discovery */
export const discovery = send((req) => discoveryReport(scope(req)));
/** GET /super-admin/ai-agents/agents */
export const agents = send((req) => agentsReport(scope(req)));
/** GET /super-admin/ai-agents/live */
export const live = send((req) => liveReport(scope(req)));
/** GET /super-admin/ai-agents/events (each read is in the audit trail: audit/reads.ts) */
export const events = send((req) => eventsList(scope(req)));
/** GET /super-admin/ai-agents/events/export (in the audit trail as an export, with its rows) */
export const exportEvents = send((req) => eventsExport(scope(req)));
