import type { Request, Response, NextFunction } from 'express';
import {
  createShortLink,
  deleteShortLink,
  listShortLinks,
  shortLinkUrl,
  updateShortLink,
} from '../services/whatsapp-shortlink.service';

/**
 * Tracked links: the links page, a campaign's links panel, and the pickers that
 * put a tracked link into a message. A link works in any message — the send
 * stamps each recipient's token onto it — so it is made once and used anywhere.
 */

const origin = (req: Request) => `${req.protocol}://${req.get('host')}`;

/** Each link with its public address (resolved here: see shortLinkUrl). */
function withUrl<T extends { code: string }>(req: Request, link: T): T & { url: string } {
  return { ...link, url: shortLinkUrl(link.code, origin(req)) };
}

function readStatus(v: unknown): 'active' | 'disabled' | 'all' {
  return v === 'active' || v === 'disabled' ? v : 'all';
}

/** GET /links?q=&status=active|disabled|all&campaignId=<id>|none */
export const list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const campaign = typeof req.query.campaignId === 'string' ? req.query.campaignId : undefined;
    const limit = parseInt(String(req.query.limit), 10);
    const { items, total } = await listShortLinks({
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      status: readStatus(req.query.status),
      // `none`: the links no campaign has used yet
      ...(campaign ? { campaignId: campaign === 'none' ? null : campaign } : {}),
      limit: Number.isFinite(limit) ? limit : undefined,
    });
    res.json({ success: true, data: { items: items.map((l) => withUrl(req, l)), total } });
  } catch (e) {
    next(e);
  }
};

/**
 * GET /links/options — the switched-on links, for the pickers in a chat's
 * boxes: the reply, a caption, an interactive message, a template sent from a
 * chat (a new chat by phone number included). Read with the inbox: an agent
 * who may reply may put a tracked link in the message.
 */
export const options = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { items } = await listShortLinks({
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      status: 'active',
      limit: 100,
    });
    res.json({
      success: true,
      data: items.map((l) =>
        withUrl(req, {
          id: l.id,
          code: l.code,
          name: l.name,
          targetUrl: l.targetUrl,
          campaign: l.campaign,
        })
      ),
    });
  } catch (e) {
    next(e);
  }
};

/** POST /links */
export const create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const link = await createShortLink({
      targetUrl: req.body.targetUrl,
      name: req.body.name ?? null,
      campaignId: req.body.campaignId ?? null,
      createdBy: req.user!.id,
    });
    res.status(201).json({ success: true, data: withUrl(req, link) });
  } catch (e) {
    next(e);
  }
};

/** PATCH /links/:id — where it goes, its label, its campaign, switched on or off. */
export const update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const link = await updateShortLink(String(req.params.id), {
      targetUrl: req.body.targetUrl,
      name: req.body.name,
      campaignId: req.body.campaignId,
      disabled: req.body.disabled,
    });
    res.json({ success: true, data: withUrl(req, link) });
  } catch (e) {
    next(e);
  }
};

/** DELETE /links/:id — only a link nobody has clicked (one with clicks is switched off). */
export const remove = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const link = await deleteShortLink(String(req.params.id));
    res.json({ success: true, data: { id: link.id } });
  } catch (e) {
    next(e);
  }
};
