/*
# Chiffrement applicatif des données sensibles (AES-256-GCM)

Les colonnes `User.phone`, `nif`, `stat`, `rcs`, `companyAddress`,
`providerAddress` et `ProviderSubscriptionPayment.phone` stockent désormais un
chiffré (`enc:v1:…`) produit par l’application.

- L’unicité du téléphone passe sur `phoneHash` (empreinte HMAC) : deux chiffrés
  du même numéro sont différents, l’index unique sur `phone` ne protège plus rien.
- `providerAddress` passe en TEXT : le chiffré dépasse 32 caractères (la limite
  de saisie reste validée côté application).

Les lignes existantes sont chiffrées après déploiement par
`/api/cron/encrypt-sensitive-data`.
*/

ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "phoneHash" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "User_phoneHash_key" ON "User" ("phoneHash");

DROP INDEX IF EXISTS "User_phone_key";

ALTER TABLE "User"
  ALTER COLUMN "providerAddress" TYPE TEXT;
