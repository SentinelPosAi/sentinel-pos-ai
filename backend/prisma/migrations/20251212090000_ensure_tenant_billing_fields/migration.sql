-- Ensure Tenant billing fields exist (idempotent for reset environments)
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "billingMode" TEXT DEFAULT 'manual';
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "billingStatus" TEXT DEFAULT 'inactive';
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "stripeCustomerId" TEXT;
ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "stripeSubscriptionId" TEXT;
