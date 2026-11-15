/**
 * The WhatsApp account tools Meta exposes beside messaging: a number's display
 * name and blue tick, QR codes and short chat links, welcome sequences for
 * click-to-WhatsApp ads, template groups and their analytics, the Marketing
 * Messages API, the Conversions API and the Flows encryption keys.
 *
 * Every handler names its number with `?channelId=` (the default number when
 * omitted), like the other per-number routes.
 */
import type { NextFunction, Request, Response } from 'express';
import {
  getNumberIdentity,
  refreshNumberIdentity,
  requestDisplayNameChange,
  requestOfficialBusinessAccount,
} from '../services/whatsapp-number-identity.service';
import {
  createQrCode,
  deleteQrCode,
  listQrCodes,
  plainChatLink,
  renderQrImage,
  updateQrCode,
} from '../services/whatsapp-qr-codes.service';
import {
  createWelcomeSequence,
  deleteWelcomeSequence,
  listWelcomeSequences,
  updateWelcomeSequence,
} from '../services/whatsapp-welcome-sequences.service';
import {
  createTemplateGroup,
  deleteTemplateGroup,
  enableInsights,
  getInsightsEnabled,
  getTemplateGroup,
  getTemplateGroupAnalytics,
  listTemplateGroups,
  updateTemplateGroup,
} from '../services/whatsapp-template-groups.service';
import {
  getMarketingMessagesMetrics,
  getMarketingMessagesStatus,
  getMaxPriceAgreement,
  getReachEstimate,
  getTemplateOptimization,
  requestMaxPriceAgreement,
  setCloudApiMarketingDisabled,
  setWabaCreativeFeatures,
  updateMarketingRouting,
  updateTemplateOptimization,
} from '../services/whatsapp-marketing-messages.service';
import {
  connectCapiDataset,
  getCapiStatus,
  resendConversion,
  updateCapiSettings,
} from '../services/whatsapp-capi.service';
import {
  checkFlowKey,
  getFlowKeyState,
  retireFlowKey,
  reuploadFlowKey,
  rotateFlowKey,
} from '../services/whatsapp-flow-keys.service';
import { channelWithToken } from '../services/whatsapp-channel.service';

type Handler = (req: Request, res: Response) => Promise<unknown>;

/** Run a handler and answer `{ success, data }`, or pass the error on. */
function handle(fn: Handler) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await fn(req, res);
      if (!res.headersSent) res.json({ success: true, data });
    } catch (e) {
      next(e);
    }
  };
}

const channelOf = (req: Request): string | undefined =>
  typeof req.query.channelId === 'string' && req.query.channelId ? req.query.channelId : undefined;

const param = (req: Request, name: string): string => String(req.params[name] ?? '');

// ── Display name and Official Business Account ──────────────────────────────

export const getIdentity = handle((req) => getNumberIdentity(channelOf(req)));
export const refreshIdentity = handle((req) => refreshNumberIdentity(channelOf(req)));

export const requestDisplayName = handle(async (req, res) => {
  const data = await requestDisplayNameChange(channelOf(req), String(req.body.displayName));
  res.locals.auditEntityId = data.channelId;
  return data;
});

export const requestOba = handle(async (req, res) => {
  const data = await requestOfficialBusinessAccount(channelOf(req), req.body);
  res.locals.auditEntityId = data.channelId;
  return data;
});

// ── QR codes and chat links ─────────────────────────────────────────────────

export const listQr = handle(async (req) => {
  const { channel } = await channelWithToken(channelOf(req));
  return {
    channelId: channel.id,
    displayPhone: channel.displayPhone,
    // A plain wa.me link with no message, for "chat with us" buttons
    chatLink: plainChatLink(channel.displayPhone),
    codes: await listQrCodes(channel.id),
  };
});

export const createQr = handle((req) =>
  createQrCode(channelOf(req), String(req.body.prefilledMessage))
);

export const updateQr = handle((req) =>
  updateQrCode(channelOf(req), param(req, 'code'), String(req.body.prefilledMessage))
);

export const deleteQr = handle(async (req) => {
  await deleteQrCode(channelOf(req), param(req, 'code'));
  return { deleted: true };
});

/** The QR image for a wa.me link (PNG or SVG), drawn here. */
export const qrImage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const link = String(req.query.link ?? '');
    const format = req.query.format === 'svg' ? 'svg' : 'png';
    const size = Number(req.query.size ?? 512);
    const { body, contentType } = await renderQrImage(link, format, size);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    if (req.query.download) {
      res.setHeader('Content-Disposition', `attachment; filename="whatsapp-qr.${format}"`);
    }
    res.send(body);
  } catch (e) {
    next(e);
  }
};

// ── Welcome message sequences ───────────────────────────────────────────────

export const listWelcome = handle((req) => listWelcomeSequences(channelOf(req)));
export const createWelcome = handle((req) => createWelcomeSequence(channelOf(req), req.body));
export const updateWelcome = handle((req) =>
  updateWelcomeSequence(channelOf(req), param(req, 'id'), req.body)
);
export const deleteWelcome = handle(async (req) => {
  await deleteWelcomeSequence(channelOf(req), param(req, 'id'));
  return { deleted: true };
});

// ── Template groups ──────────────────────────────────────────────────────────

export const listGroups = handle(async () => {
  const [groups, insightsEnabled] = await Promise.all([listTemplateGroups(), getInsightsEnabled()]);
  return { groups, insightsEnabled };
});
export const getGroup = handle((req) => getTemplateGroup(param(req, 'id')));
export const createGroup = handle((req) => createTemplateGroup(req.body));
export const updateGroup = handle((req) => updateTemplateGroup(param(req, 'id'), req.body));
export const deleteGroup = handle(async (req) => {
  await deleteTemplateGroup(param(req, 'id'));
  return { deleted: true };
});
export const groupAnalytics = handle((req) =>
  getTemplateGroupAnalytics(req.query.groupIds as unknown as string[], Number(req.query.days ?? 30))
);
export const enableGroupInsights = handle(async () => {
  await enableInsights();
  return { insightsEnabled: true };
});

// ── Marketing Messages API ───────────────────────────────────────────────────

export const getMarketingStatus = handle((req) => getMarketingMessagesStatus(channelOf(req)));
export const updateRouting = handle((req) => updateMarketingRouting(req.body));
export const updateCloudApiMarketing = handle((req) =>
  setCloudApiMarketingDisabled(channelOf(req), req.body.disabled === true)
);
export const updateCreativeFeatures = handle((req) =>
  setWabaCreativeFeatures(channelOf(req), req.body.creativeFeatures)
);
export const getMarketingMetrics = handle((req) =>
  getMarketingMessagesMetrics(Number(req.query.days ?? 30))
);
export const getAgreement = handle((req) => getMaxPriceAgreement(channelOf(req)));
export const requestAgreement = handle((req) => requestMaxPriceAgreement(channelOf(req), req.body));
export const reachEstimate = handle((req) =>
  getReachEstimate(channelOf(req), {
    countries: req.query.countries as unknown as string[],
    interval: (req.query.interval as 'L1D' | 'L7D' | 'L14D' | 'L28D' | undefined) ?? 'L7D',
  })
);
export const getOptimization = handle((req) => getTemplateOptimization(param(req, 'id')));
export const updateOptimization = handle((req) =>
  updateTemplateOptimization(param(req, 'id'), req.body)
);

// ── Conversions API ──────────────────────────────────────────────────────────

export const getCapi = handle(() => getCapiStatus());
export const connectCapi = handle((req) => connectCapiDataset(channelOf(req)));
export const updateCapi = handle((req) => updateCapiSettings(req.body));
export const resendCapi = handle((req) => resendConversion(param(req, 'id')));

// ── Flows encryption keys ────────────────────────────────────────────────────

export const getFlowKeys = handle((req) => getFlowKeyState(channelOf(req)));
export const checkFlowKeys = handle((req) => checkFlowKey(channelOf(req)));
export const rotateFlowKeys = handle(async (req, res) => {
  const data = await rotateFlowKey(channelOf(req), req.user?.id ?? null);
  res.locals.auditEntityId = data.keys.find((k) => k.status === 'ACTIVE')?.id;
  return data;
});
export const reuploadFlowKeys = handle((req) => reuploadFlowKey(channelOf(req)));
export const retireFlowKeys = handle((req) => retireFlowKey(channelOf(req), param(req, 'id')));
