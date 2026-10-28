-- A refund Razorpay couldn't complete now tells the customer (in-app and
-- email) instead of only the log. The new value is not used in this
-- migration, so ADD VALUE is safe in its transaction (PostgreSQL 12+).
-- Additive: old pods never send it.

ALTER TYPE "BillingNotificationKind" ADD VALUE 'REFUND_FAILED';
