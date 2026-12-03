-- Index pour les compteurs non lus, l’export RGPD et les avis publics.

CREATE INDEX IF NOT EXISTS "Message_conversationId_unread_idx"
  ON "Message" ("conversationId")
  WHERE "readAt" IS NULL;

CREATE INDEX IF NOT EXISTS "Message_senderId_idx"
  ON "Message" ("senderId");

CREATE INDEX IF NOT EXISTS "Review_targetId_createdAt_idx"
  ON "Review" ("targetId", "createdAt");
