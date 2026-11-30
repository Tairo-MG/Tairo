import { Prisma } from "@/generated/prisma/client";
import {
  blindIndex,
  decryptText,
  encryptText,
  isEncryptedText,
} from "@/lib/crypto/data-encryption";

/**
 * Colonnes chiffrées en base, par modèle Prisma.
 *
 * Contraintes d'une colonne chiffrée :
 * - pas de `where` / `orderBy` dessus (le chiffré change à chaque écriture) :
 *   pour une recherche exacte, passer par un index aveugle (BLIND_INDEXES) ;
 * - écrire le modèle directement (`prisma.user.update`) : une écriture
 *   imbriquée via une relation n'est pas chiffrée ;
 * - `$queryRaw` renvoie la valeur chiffrée telle quelle.
 */
export const ENCRYPTED_FIELDS: Record<string, readonly string[]> = {
  User: ["phone", "nif", "stat", "rcs", "companyAddress", "providerAddress"],
  ProviderSubscriptionPayment: ["phone"],
};

/** Colonne chiffrée → colonne d'empreinte, tenue à jour à chaque écriture. */
const BLIND_INDEXES: Record<string, Record<string, string>> = {
  User: { phone: "phoneHash" },
};

const ENCRYPTED_FIELD_NAMES = new Set(Object.values(ENCRYPTED_FIELDS).flat());
const WRITE_PAYLOAD_KEYS = ["data", "create", "update"] as const;

type Row = Record<string, unknown>;

function isPlainObject(value: unknown): value is Row {
  if (typeof value !== "object" || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Valeur écrite : `"x"`, `{ set: "x" }`, `null`, ou absente (`undefined`). */
function writtenValue(value: unknown): string | null | undefined {
  const scalar = isPlainObject(value) && "set" in value ? value.set : value;
  return typeof scalar === "string" || scalar === null ? scalar : undefined;
}

function encryptRow(model: string, row: Row): Row {
  const out = { ...row };
  for (const field of ENCRYPTED_FIELDS[model]) {
    const plain = writtenValue(row[field]);
    if (plain === undefined) continue;
    out[field] = plain === null ? null : encryptText(plain, field);
    const hashField = BLIND_INDEXES[model]?.[field];
    if (hashField) {
      out[hashField] = plain === null ? null : blindIndex(plain, field);
    }
  }
  return out;
}

export function encryptWriteArgs(model: string, args: Row): Row {
  if (!(model in ENCRYPTED_FIELDS)) return args;
  const out = { ...args };
  for (const key of WRITE_PAYLOAD_KEYS) {
    const payload = args[key];
    if (Array.isArray(payload)) {
      out[key] = payload.map((row) => encryptRow(model, row));
    } else if (isPlainObject(payload)) {
      out[key] = encryptRow(model, payload);
    }
  }
  return out;
}

function decryptInPlace(node: unknown): void {
  if (Array.isArray(node)) {
    for (const item of node) decryptInPlace(item);
  } else if (isPlainObject(node)) {
    for (const [key, value] of Object.entries(node)) {
      if (typeof value !== "string") {
        decryptInPlace(value);
      } else if (ENCRYPTED_FIELD_NAMES.has(key) && isEncryptedText(value)) {
        node[key] = decryptText(value, key);
      }
    }
  }
}

/**
 * Déchiffre en place, relations imbriquées comprises. Les valeurs sans préfixe
 * (lignes antérieures au chiffrement) sont renvoyées telles quelles.
 */
export function decryptResult<T>(result: T): T {
  decryptInPlace(result);
  return result;
}

/** Filtre d'égalité sur `User.phone` (numéro normalisé, 10 chiffres). */
export function userPhoneWhere(phone: string): Prisma.UserWhereInput {
  return {
    OR: [
      { phoneHash: blindIndex(phone, "phone") },
      // Lignes antérieures au chiffrement, tant que le rattrapage
      // (/api/cron/encrypt-sensitive-data) n'a pas tout traité.
      { phone },
    ],
  };
}

export const encryptedFieldsExtension = Prisma.defineExtension({
  name: "encrypted-fields",
  query: {
    $allModels: {
      async $allOperations({ model, args, query }) {
        const result = await query(
          encryptWriteArgs(model, args as Row) as typeof args
        );
        return decryptResult(result);
      },
    },
  },
});
