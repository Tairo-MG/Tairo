import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
} from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** Préfixe des valeurs chiffrées en base. `v1` = AES-256-GCM, sous-clés HKDF-SHA256. */
export const ENCRYPTED_TEXT_PREFIX = "enc:v1:";

export const DATA_ENCRYPTION_KEY_ERROR =
  "DATA_ENCRYPTION_KEY doit contenir 32 octets en base64 ou en hex (openssl rand -base64 32)";

type DerivedKeys = { encryption: Buffer; blindIndex: Buffer };

let cachedKeys: DerivedKeys | null = null;

function parseMasterKey(raw: string | undefined): Buffer | null {
  const value = raw?.trim();
  if (!value) return null;
  const key = /^[0-9a-f]{64}$/i.test(value)
    ? Buffer.from(value, "hex")
    : Buffer.from(value, "base64");
  return key.length === KEY_BYTES ? key : null;
}

export function isValidDataEncryptionKey(raw: string | undefined): boolean {
  return parseMasterKey(raw) !== null;
}

function deriveKey(master: Buffer, purpose: string): Buffer {
  return Buffer.from(
    hkdfSync("sha256", master, Buffer.alloc(0), `tairo:${purpose}:v1`, KEY_BYTES)
  );
}

function getKeys(): DerivedKeys {
  if (cachedKeys) return cachedKeys;
  const master = parseMasterKey(process.env.DATA_ENCRYPTION_KEY);
  if (!master) throw new Error(DATA_ENCRYPTION_KEY_ERROR);
  cachedKeys = {
    encryption: deriveKey(master, "encryption"),
    blindIndex: deriveKey(master, "blind-index"),
  };
  return cachedKeys;
}

/** Test helper — relit DATA_ENCRYPTION_KEY au prochain appel. */
export function resetDataEncryptionKeysForTests(): void {
  cachedKeys = null;
}

/** Format scellé : IV (12 octets) + tag d'authentification (16) + chiffré. */
function seal(plain: Buffer, context: string): Buffer {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, getKeys().encryption, iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
}

function open(sealed: Buffer, context: string): Buffer {
  if (sealed.length < IV_BYTES + TAG_BYTES) {
    throw new Error("Donnée chiffrée tronquée");
  }
  const decipher = createDecipheriv(
    ALGORITHM,
    getKeys().encryption,
    sealed.subarray(0, IV_BYTES),
    { authTagLength: TAG_BYTES }
  );
  decipher.setAAD(Buffer.from(context, "utf8"));
  decipher.setAuthTag(sealed.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
  try {
    return Buffer.concat([
      decipher.update(sealed.subarray(IV_BYTES + TAG_BYTES)),
      decipher.final(),
    ]);
  } catch (cause) {
    throw new Error(
      `Déchiffrement impossible (${context}) : clé incorrecte ou donnée altérée`,
      { cause }
    );
  }
}

export function isEncryptedText(value: string): boolean {
  return value.startsWith(ENCRYPTED_TEXT_PREFIX);
}

/**
 * `context` est authentifié avec la donnée : une valeur chiffrée déplacée vers
 * un autre contexte (autre colonne, autre fichier) ne se déchiffre plus.
 */
export function encryptText(plain: string, context: string): string {
  return (
    ENCRYPTED_TEXT_PREFIX +
    seal(Buffer.from(plain, "utf8"), context).toString("base64url")
  );
}

export function decryptText(encrypted: string, context: string): string {
  if (!isEncryptedText(encrypted)) {
    throw new Error(`Valeur non chiffrée (${context})`);
  }
  const sealed = Buffer.from(
    encrypted.slice(ENCRYPTED_TEXT_PREFIX.length),
    "base64url"
  );
  return open(sealed, context).toString("utf8");
}

export function encryptBuffer(plain: Buffer, context: string): Buffer {
  return seal(plain, context);
}

export function decryptBuffer(encrypted: Buffer, context: string): Buffer {
  return open(encrypted, context);
}

/**
 * Empreinte déterministe (HMAC-SHA256) d'une valeur chiffrée par ailleurs :
 * permet l'unicité et la recherche exacte sans déchiffrer la colonne.
 */
export function blindIndex(value: string, context: string): string {
  return createHmac("sha256", getKeys().blindIndex)
    .update(`${context}\0${value}`)
    .digest("hex");
}
