import prisma from "@/lib/prisma";
import { ENCRYPTED_TEXT_PREFIX } from "@/lib/crypto/data-encryption";
import { ENCRYPTED_FIELDS } from "@/lib/crypto/prisma-encryption";
import {
  KYC_ENCRYPTED_SUFFIX,
  deleteKycFile,
  encryptLegacyKycFile,
} from "@/lib/kyc/kyc-storage";
import { logger } from "@/lib/logger";

const ROW_BATCH_SIZE = 200;
const KYC_BATCH_SIZE = 20;

export type BackfillCount = { encrypted: number; failed: number };

type LegacyRow = { id: string } & Record<string, unknown>;

/** Sous-ensemble des delegates Prisma utilisé ici, sans leurs types génériques. */
type RowDelegate = {
  findMany(args: {
    where: object;
    select: object;
    take: number;
  }): Promise<LegacyRow[]>;
  update(args: { where: { id: string }; data: object }): Promise<unknown>;
};

async function processBatch<T extends { id: string }>(
  label: string,
  rows: T[],
  encryptOne: (row: T) => Promise<void>
): Promise<BackfillCount> {
  const count: BackfillCount = { encrypted: 0, failed: 0 };
  for (const row of rows) {
    try {
      await encryptOne(row);
      count.encrypted++;
    } catch (err) {
      count.failed++;
      logger.error({ err, id: row.id }, `Chiffrement impossible : ${label}`);
    }
  }
  return count;
}

/**
 * Réécrit les lignes dont une colonne chiffrée est encore en clair : la lecture
 * passe les valeurs en clair telles quelles, l'écriture les chiffre.
 */
async function encryptLegacyRows(
  model: string,
  delegate: RowDelegate,
  extraWhere: object[] = []
): Promise<BackfillCount> {
  const fields = ENCRYPTED_FIELDS[model];
  const rows = await delegate.findMany({
    where: {
      OR: [
        ...fields.map((field) => ({
          [field]: { not: { startsWith: ENCRYPTED_TEXT_PREFIX } },
        })),
        ...extraWhere,
      ],
    },
    select: {
      id: true,
      // Renvoyé à l'écriture pour ne pas modifier la date de mise à jour.
      updatedAt: true,
      ...Object.fromEntries(fields.map((field) => [field, true])),
    },
    take: ROW_BATCH_SIZE,
  });

  return processBatch(model, rows, async ({ id, ...data }) => {
    await delegate.update({ where: { id }, data });
  });
}

async function encryptLegacyKycFiles(): Promise<BackfillCount> {
  const documents = await prisma.providerKycDocument.findMany({
    where: { NOT: { storedName: { endsWith: KYC_ENCRYPTED_SUFFIX } } },
    select: { id: true, userId: true, storedName: true },
    take: KYC_BATCH_SIZE,
  });

  return processBatch("ProviderKycDocument", documents, async (doc) => {
    const storedName = await encryptLegacyKycFile(doc.userId, doc.storedName);
    await prisma.providerKycDocument.update({
      where: { id: doc.id },
      data: { storedName },
    });
    await deleteKycFile(doc.userId, doc.storedName);
  });
}

/**
 * Chiffre par lots les données antérieures au chiffrement. Idempotent : à
 * rappeler tant que `done` est faux.
 */
export async function encryptExistingSensitiveData() {
  const users = await encryptLegacyRows(
    "User",
    prisma.user as unknown as RowDelegate,
    [{ phone: { not: null }, phoneHash: null }]
  );
  const subscriptionPayments = await encryptLegacyRows(
    "ProviderSubscriptionPayment",
    prisma.providerSubscriptionPayment as unknown as RowDelegate
  );
  const kycDocuments = await encryptLegacyKycFiles();

  const counts = [users, subscriptionPayments, kycDocuments];
  return {
    users,
    subscriptionPayments,
    kycDocuments,
    failed: counts.reduce((sum, c) => sum + c.failed, 0),
    done: counts.every((c) => c.encrypted === 0 && c.failed === 0),
  };
}
