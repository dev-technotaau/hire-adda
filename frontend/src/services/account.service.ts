import type { AxiosRequestConfig } from 'axios';
import api from '@/lib/api';
import { API } from '@/constants/api';
import type { ApiResponse } from '@/types/api';
import type { AccountDeletion, DataExportState, ReauthProof } from '@/types/auth';

/** A 429 here is a lockout to show at once, not a blip to wait out (session.service.ts) */
const NO_RATE_LIMIT_RETRY = { _rateLimitRetry: true } as AxiosRequestConfig;

/** Settings: deleting the account, and downloading its data (23 Dec 2026). */
export const accountService = {
  /** What deleting it does, and where a request stands. */
  async getDeletion(): Promise<ApiResponse<AccountDeletion>> {
    return (await api.get(API.AUTH.DELETION)).data;
  },

  /** Email a confirmation code (accounts with no password and no two-factor). */
  async sendDeletionCode(): Promise<ApiResponse<null>> {
    return (await api.post(API.AUTH.DELETION_CODE, undefined, NO_RATE_LIMIT_RETRY)).data;
  },

  /** Ask for the account to be deleted. Every session ends, this one too. */
  async requestDeletion(proof: ReauthProof): Promise<ApiResponse<{ deletesAt: string }>> {
    return (await api.post(API.AUTH.DELETION, proof, NO_RATE_LIMIT_RETRY)).data;
  },

  /** "Keep my account": the request is taken back. */
  async keepAccount(): Promise<ApiResponse<{ kept: boolean }>> {
    return (await api.delete(API.AUTH.DELETION)).data;
  },

  /** How their data download stands. */
  async getDataExport(): Promise<ApiResponse<DataExportState>> {
    return (await api.get(API.AUTH.DATA_EXPORT_STATUS)).data;
  },

  /** Ask for a copy of their data; one being made, or ready, is given back. */
  async requestDataExport(): Promise<ApiResponse<DataExportState>> {
    return (await api.post(API.AUTH.DATA_EXPORT)).data;
  },

  /** The file as a same-origin address, for a plain link: the browser downloads it itself. */
  dataExportFileUrl(id: string): string {
    return `/api/proxy${API.AUTH.DATA_EXPORT_FILE(id)}`;
  },
};
