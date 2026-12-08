/**
 * GET /api/v1/public/agent-search?q=&limit=&sources= (8 Dec 2026): what the
 * website's /.well-known/search answers AI agents from (services/agent-search;
 * frontend lib/agent). Public and read-only: what a signed-out visitor may
 * see, never more, whoever asks. Its own rate limit (agentSearchLimiter).
 */
import type { NextFunction, Request, Response } from 'express';
import { agentSearch, readAgentQuery } from '../services/agent-search';

export const search = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const read = readAgentQuery(req.query as Record<string, unknown>);
    if (!read.ok) {
      res.status(400).json({ status: 'fail', code: read.code, message: read.message });
      return;
    }
    const { cached, ...answer } = await agentSearch(read.query);
    // The same for everyone, but some of it (community posts) must be fresh
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Cache', cached ? 'HIT' : 'MISS');
    res.status(200).json({ status: 'success', data: answer });
  } catch (err) {
    next(err);
  }
};
