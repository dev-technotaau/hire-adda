import type { Request, Response, NextFunction } from 'express';
import * as groups from '../services/whatsapp-groups.service';

/** WhatsApp groups (Meta's Groups API): the groups, their people and their messages. */

const by = (req: Request) => req.user?.id ?? null;
const groupId = (req: Request) => String(req.params.id);

const handle =
  (fn: (req: Request) => Promise<unknown>, status = 200) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.status(status).json({ success: true, data: await fn(req) });
    } catch (e) {
      next(e);
    }
  };

/** GET /groups */
export const list = handle(() => groups.listGroups());

/** POST /groups */
export const create = handle((req) => groups.createGroup(req.body, by(req)), 201);

/** POST /groups/sync — catch up with Meta's list */
export const sync = handle((req) => groups.syncGroups(req.body?.channelId ?? null));

/** GET /groups/:id */
export const get = handle((req) => groups.getGroup(groupId(req)));

/** PATCH /groups/:id */
export const update = handle((req) => groups.updateGroup(groupId(req), req.body));

/** DELETE /groups/:id */
export const remove = handle((req) => groups.deleteGroup(groupId(req)));

/** POST /groups/:id/refresh — read it again from Meta */
export const refresh = handle((req) => groups.refreshGroup(groupId(req)));

/** POST /groups/:id/read — the thread was seen */
export const read = handle((req) => groups.markGroupRead(groupId(req)));

/** GET /groups/:id/invite-link */
export const inviteLink = handle((req) => groups.getInviteLink(groupId(req)));

/** POST /groups/:id/invite-link/reset */
export const resetInviteLink = handle((req) => groups.resetInviteLink(groupId(req)));

/** POST /groups/:id/invite-link/share — send it to a contact in their chat */
export const shareInviteLink = handle((req) =>
  groups.shareInviteLink(groupId(req), req.body, by(req))
);

/** POST /groups/:id/participants/remove */
export const removeParticipants = handle((req) =>
  groups.removeGroupParticipants(groupId(req), req.body.participants)
);

/** GET /groups/:id/join-requests */
export const joinRequests = handle((req) => groups.listJoinRequests(groupId(req)));

/** POST /groups/:id/join-requests — approve or reject */
export const answerJoinRequests = handle((req) =>
  groups.answerJoinRequests(groupId(req), req.body.ids, req.body.approve === true)
);

/** GET /groups/:id/messages?before=&limit= */
export const messages = handle((req) =>
  groups.listGroupMessages(groupId(req), {
    before: typeof req.query.before === 'string' ? req.query.before : null,
    limit: Number(req.query.limit) || undefined,
  })
);

/** POST /groups/:id/messages */
export const send = handle((req) => groups.sendGroupMessage(groupId(req), req.body, by(req)), 201);

/** POST /groups/:id/messages/:messageId/pin */
export const pin = handle((req) =>
  groups.pinGroupMessage(groupId(req), String(req.params.messageId), req.body)
);
