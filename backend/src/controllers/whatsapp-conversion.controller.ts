import type { Request, Response, NextFunction } from 'express';
import {
  recordConversion,
  ingestConversion,
  deleteConversion,
  getCampaignConversions,
  getContactConversions,
  attributeCampaignForContact,
  getConversionSummary,
} from '../services/whatsapp-conversion.service';
import { getWaSettings } from '../services/whatsapp-settings.service';

/**
 * GET /conversions/currency — the currency conversion values are recorded in.
 *
 * One setting serves three places: the value an agent types, every figure the
 * console shows, and what Meta's Conversions API is told. The console printed ₹
 * beside every value whatever Meta was being told, so a business that set
 * another currency for Meta saw one currency and reported another.
 */
export const currency = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const settings = await getWaSettings();
    res.json({ success: true, data: { currency: settings.capiCurrency || 'INR' } });
  } catch (e) {
    next(e);
  }
};

export const record = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const occurredAt = req.body.occurredAt ? new Date(req.body.occurredAt) : undefined;
    const conversion = await recordConversion({
      // Attribute the way the API postback does when the caller names no
      // campaign. Recording a sale from the thread is the common case — the
      // agent knows the customer, not which campaign brought them — and without
      // this it landed unattributed, so campaign ROI counted the send and never
      // the revenue. Measured back from when the sale happened.
      campaignId:
        req.body.campaignId ??
        (await attributeCampaignForContact(req.body.contactId ?? null, occurredAt)),
      contactId: req.body.contactId,
      valuePaise: req.body.valuePaise,
      note: req.body.note,
      occurredAt,
      source: 'manual',
      metaEventName: req.body.eventName ?? null,
    });
    res.status(201).json({ success: true, data: conversion });
  } catch (e) {
    next(e);
  }
};

/**
 * POST /api/v1/whatsapp/ingest/conversions — server-to-server postback.
 *
 * Mounted outside the staff session and CSRF gates with its own API key, so a
 * website or CRM can report a conversion without holding a console login. Answers
 * 200 (not 201) for a duplicate `externalId` and says so, because a retrying
 * caller needs to know the event landed exactly once.
 */
export const ingest = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { conversion, duplicate } = await ingestConversion({
      externalId: req.body.externalId,
      phone: req.body.phone,
      contactId: req.body.contactId,
      campaignId: req.body.campaignId,
      valuePaise: req.body.valuePaise,
      note: req.body.note,
      occurredAt: req.body.occurredAt ? new Date(req.body.occurredAt) : undefined,
      metaEventName: req.body.eventName ?? null,
      // Set by requireConversionApiKey when a key made in settings was used
      apiKeyId: typeof res.locals.waApiKeyId === 'string' ? res.locals.waApiKeyId : null,
    });
    res.status(duplicate ? 200 : 201).json({ success: true, duplicate, data: conversion });
  } catch (e) {
    next(e);
  }
};

/** DELETE /whatsapp/conversions/:id — undo a mistyped or double-clicked entry. */
export const remove = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    res.json({ success: true, data: await deleteConversion(String(req.params.id)) });
  } catch (e) {
    next(e);
  }
};

/** One contact's conversions and their total value. */
export const byContact = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const parsed = parseInt(String(req.query.limit), 10);
    res.json({
      success: true,
      data: await getContactConversions(String(req.params.id), {
        limit: Number.isFinite(parsed) ? parsed : undefined,
      }),
    });
  } catch (e) {
    next(e);
  }
};

export const byCampaign = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const parsed = parseInt(String(req.query.limit), 10);
    res.json({
      success: true,
      data: await getCampaignConversions(String(req.params.id), {
        limit: Number.isFinite(parsed) ? parsed : undefined,
      }),
    });
  } catch (e) {
    next(e);
  }
};

export const summary = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    // Same `?days` contract as every other analytics route, so the page's range
    // control reaches this figure too. Omitted = lifetime.
    const parsed = parseInt(String(req.query.days), 10);
    const days = Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
    res.json({ success: true, data: await getConversionSummary(days) });
  } catch (e) {
    next(e);
  }
};
