import type { Request, Response, NextFunction } from 'express';
import * as BillingAddressService from '../services/billing-address.service';
import { success, created, noContent } from '../utils/response';
import { billingUserIdOf } from '../middleware/billing-account';

export const list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const items = await BillingAddressService.listAddresses(billingUserIdOf(req));
    success(res, items, 'Billing addresses fetched');
  } catch (err) {
    next(err);
  }
};

/** The company's GSTIN, name and address, to start a GST billing address from (23 Nov 2026) */
export const gstPrefill = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const prefill = await BillingAddressService.gstPrefill(billingUserIdOf(req));
    success(res, prefill, 'GST details prefill');
  } catch (err) {
    next(err);
  }
};

export const get = async (
  req: Request<{ id: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const item = await BillingAddressService.getAddress({
      userId: billingUserIdOf(req),
      id: req.params.id,
    });
    success(res, item, 'Billing address fetched');
  } catch (err) {
    next(err);
  }
};

export const create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const item = await BillingAddressService.createAddress({
      userId: billingUserIdOf(req),
      data: req.body,
    });
    created(res, item, 'Billing address created');
  } catch (err) {
    next(err);
  }
};

export const update = async (
  req: Request<{ id: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const item = await BillingAddressService.updateAddress({
      userId: billingUserIdOf(req),
      id: req.params.id,
      data: req.body,
    });
    success(res, item, 'Billing address updated');
  } catch (err) {
    next(err);
  }
};

export const remove = async (
  req: Request<{ id: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await BillingAddressService.deleteAddress({ userId: billingUserIdOf(req), id: req.params.id });
    noContent(res);
  } catch (err) {
    next(err);
  }
};

export const setDefault = async (
  req: Request<{ id: string }>,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const item = await BillingAddressService.setDefaultAddress({
      userId: billingUserIdOf(req),
      id: req.params.id,
    });
    success(res, item, 'Default billing address updated');
  } catch (err) {
    next(err);
  }
};
