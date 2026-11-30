-- Droit à l’effacement : marqueur d’anonymisation (le User est conservé pour les FK Restrict / factures).
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "User_deletedAt_idx" ON "User"("deletedAt");
