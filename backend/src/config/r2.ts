import { S3Client } from '@aws-sdk/client-s3';
import { env } from './env';

// Cloudflare R2 Client (S3 Compatible)
export const r2Client =
  env.CLOUDFLARE_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY
    ? new S3Client({
        region: 'auto',
        endpoint: `https://${env.CLOUDFLARE_ACCOUNT_ID}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId: env.R2_ACCESS_KEY_ID,
          secretAccessKey: env.R2_SECRET_ACCESS_KEY,
        },
      })
    : null;

// The public bucket (assets.hireadda.in): community media and email images only
export const R2_BUCKET_NAME = env.R2_BUCKET_NAME;

// The private bucket: every other file (storage/kinds.ts). No public address.
// Not set: the one bucket holds everything, as before this split.
export const R2_PRIVATE_BUCKET_NAME = env.R2_PRIVATE_BUCKET_NAME || env.R2_BUCKET_NAME;
