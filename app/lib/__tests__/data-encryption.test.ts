import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ENCRYPTED_TEXT_PREFIX,
  blindIndex,
  decryptBuffer,
  decryptText,
  encryptBuffer,
  encryptText,
  isValidDataEncryptionKey,
  resetDataEncryptionKeysForTests,
} from "@/lib/crypto/data-encryption";
import {
  decryptResult,
  encryptWriteArgs,
  userPhoneWhere,
} from "@/lib/crypto/prisma-encryption";
import type { StorageBackend } from "@/lib/storage/backend";

const TEST_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const OTHER_KEY = Buffer.alloc(32, 7).toString("base64");
const USER_ID = "cmb1x2y3z4a5b6c7d8e9f0g1h";

const files = new Map<string, Buffer>();
const memoryBackend: StorageBackend = {
  put: async (key, buffer) => void files.set(key, buffer),
  get: async (key) => files.get(key) ?? null,
  delete: async (key) => void files.delete(key),
  exists: async (key) => files.has(key),
};

vi.mock("@/lib/storage/backend", () => ({
  getStorageBackend: () => memoryBackend,
}));

function useKey(key: string | undefined) {
  if (key === undefined) delete process.env.DATA_ENCRYPTION_KEY;
  else process.env.DATA_ENCRYPTION_KEY = key;
  resetDataEncryptionKeysForTests();
}

const previousKey = process.env.DATA_ENCRYPTION_KEY;
beforeAll(() => useKey(TEST_KEY));
beforeEach(() => useKey(TEST_KEY));
afterAll(() => useKey(previousKey));

describe("clé DATA_ENCRYPTION_KEY", () => {
  it("accepte 32 octets en hex ou en base64", () => {
    expect(isValidDataEncryptionKey(TEST_KEY)).toBe(true);
    expect(isValidDataEncryptionKey(OTHER_KEY)).toBe(true);
  });

  it("refuse une clé absente ou de mauvaise taille", () => {
    expect(isValidDataEncryptionKey(undefined)).toBe(false);
    expect(isValidDataEncryptionKey("")).toBe(false);
    expect(isValidDataEncryptionKey("trop-courte")).toBe(false);
    expect(isValidDataEncryptionKey(Buffer.alloc(16).toString("base64"))).toBe(false);
  });

  it("échoue à l'écriture sans clé, plutôt que de stocker en clair", () => {
    useKey(undefined);
    expect(() => encryptText("0340000000", "phone")).toThrow(/DATA_ENCRYPTION_KEY/);
  });
});

describe("encryptText / decryptText", () => {
  it("fait l'aller-retour, accents compris", () => {
    const encrypted = encryptText("Lot II A 12 Antanànarivo", "companyAddress");
    expect(encrypted.startsWith(ENCRYPTED_TEXT_PREFIX)).toBe(true);
    expect(encrypted).not.toContain("Antan");
    expect(decryptText(encrypted, "companyAddress")).toBe("Lot II A 12 Antanànarivo");
  });

  it("produit un chiffré différent à chaque appel", () => {
    expect(encryptText("0340000000", "phone")).not.toBe(
      encryptText("0340000000", "phone")
    );
  });

  it("refuse un chiffré déplacé vers un autre contexte", () => {
    const encrypted = encryptText("3002064702", "nif");
    expect(() => decryptText(encrypted, "stat")).toThrow(/Déchiffrement impossible/);
  });

  it("refuse un chiffré altéré", () => {
    const encrypted = encryptText("3002064702", "nif");
    const sealed = Buffer.from(
      encrypted.slice(ENCRYPTED_TEXT_PREFIX.length),
      "base64url"
    );
    sealed[sealed.length - 1] ^= 1;
    const tampered = ENCRYPTED_TEXT_PREFIX + sealed.toString("base64url");
    expect(() => decryptText(tampered, "nif")).toThrow(/Déchiffrement impossible/);
  });

  it("refuse une autre clé", () => {
    const encrypted = encryptText("3002064702", "nif");
    useKey(OTHER_KEY);
    expect(() => decryptText(encrypted, "nif")).toThrow(/Déchiffrement impossible/);
  });

  it("refuse une valeur non chiffrée", () => {
    expect(() => decryptText("0340000000", "phone")).toThrow(/non chiffrée/);
  });
});

describe("encryptBuffer / decryptBuffer", () => {
  it("fait l'aller-retour sur un contenu binaire", () => {
    const plain = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x10, 0x4a]);
    const encrypted = encryptBuffer(plain, "kyc/u1/a.jpg.enc");
    expect(encrypted.equals(plain)).toBe(false);
    expect(decryptBuffer(encrypted, "kyc/u1/a.jpg.enc").equals(plain)).toBe(true);
  });

  it("refuse un fichier déplacé vers une autre clé de stockage", () => {
    const encrypted = encryptBuffer(Buffer.from("cin"), "kyc/u1/a.jpg.enc");
    expect(() => decryptBuffer(encrypted, "kyc/u2/a.jpg.enc")).toThrow();
  });
});

describe("blindIndex", () => {
  it("est déterministe, et dépend de la valeur, du contexte et de la clé", () => {
    const hash = blindIndex("0340000000", "phone");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(blindIndex("0340000000", "phone")).toBe(hash);
    expect(blindIndex("0340000001", "phone")).not.toBe(hash);
    expect(blindIndex("0340000000", "autre")).not.toBe(hash);
    useKey(OTHER_KEY);
    expect(blindIndex("0340000000", "phone")).not.toBe(hash);
  });
});

describe("encryptWriteArgs", () => {
  it("chiffre les colonnes sensibles de User et pose l'empreinte du téléphone", () => {
    const data = { name: "Rabe", phone: "0340000000", nif: "3002064702", stat: null };
    const out = encryptWriteArgs("User", { where: { id: "u1" }, data }) as {
      where: unknown;
      data: Record<string, string | null>;
    };

    expect(out.where).toEqual({ id: "u1" });
    expect(out.data.name).toBe("Rabe");
    expect(decryptText(out.data.phone!, "phone")).toBe("0340000000");
    expect(decryptText(out.data.nif!, "nif")).toBe("3002064702");
    expect(out.data.stat).toBeNull();
    expect(out.data.phoneHash).toBe(blindIndex("0340000000", "phone"));
    // L'objet de l'appelant reste en clair (réutilisable, pas de double chiffrement).
    expect(data.phone).toBe("0340000000");
  });

  it("efface l'empreinte quand le téléphone est retiré", () => {
    const out = encryptWriteArgs("User", { data: { phone: null } });
    expect(out.data).toEqual({ phone: null, phoneHash: null });
  });

  it("ne touche pas l'empreinte si le téléphone n'est pas écrit", () => {
    const out = encryptWriteArgs("User", { data: { bio: "Plombier" } });
    expect(out.data).toEqual({ bio: "Plombier" });
  });

  it("gère { set }, upsert et createMany", () => {
    const set = encryptWriteArgs("User", { data: { nif: { set: "3002064702" } } }) as {
      data: { nif: string };
    };
    expect(decryptText(set.data.nif, "nif")).toBe("3002064702");

    const upsert = encryptWriteArgs("User", {
      create: { phone: "0340000000" },
      update: { phone: "0340000001" },
    }) as { create: Record<string, string>; update: Record<string, string> };
    expect(decryptText(upsert.create.phone, "phone")).toBe("0340000000");
    expect(upsert.update.phoneHash).toBe(blindIndex("0340000001", "phone"));

    const many = encryptWriteArgs("ProviderSubscriptionPayment", {
      data: [{ phone: "0340000000" }, { phone: "0320000000" }],
    }) as { data: Record<string, string>[] };
    expect(many.data.map((row) => decryptText(row.phone, "phone"))).toEqual([
      "0340000000",
      "0320000000",
    ]);
    expect(many.data[0]).not.toHaveProperty("phoneHash");
  });

  it("laisse les autres modèles intacts", () => {
    const args = { data: { phone: "0340000000" } };
    expect(encryptWriteArgs("Booking", args)).toBe(args);
  });
});

describe("decryptResult", () => {
  it("déchiffre les relations imbriquées et laisse le reste intact", () => {
    const createdAt = new Date();
    const result = decryptResult({
      id: "b1",
      createdAt,
      amount: 12000,
      client: { name: "Rabe", phone: encryptText("0340000000", "phone") },
      provider: {
        phone: null,
        nif: encryptText("3002064702", "nif"),
        services: [{ title: "Plomberie" }],
      },
    });

    expect(result.client.phone).toBe("0340000000");
    expect(result.provider).toEqual({
      phone: null,
      nif: "3002064702",
      services: [{ title: "Plomberie" }],
    });
    expect(result.createdAt).toBe(createdAt);
  });

  it("renvoie telles quelles les valeurs antérieures au chiffrement", () => {
    expect(decryptResult([{ phone: "0340000000" }])).toEqual([{ phone: "0340000000" }]);
  });

  it("ne déchiffre pas une colonne non sensible qui commence par le préfixe", () => {
    const content = `${ENCRYPTED_TEXT_PREFIX}message d'un utilisateur`;
    expect(decryptResult({ content })).toEqual({ content });
  });

  it("passe les résultats non objets (count, null)", () => {
    expect(decryptResult(3)).toBe(3);
    expect(decryptResult(null)).toBeNull();
  });
});

describe("userPhoneWhere", () => {
  it("cherche par empreinte, et en clair pour les lignes non encore chiffrées", () => {
    expect(userPhoneWhere("0340000000")).toEqual({
      OR: [
        { phoneHash: blindIndex("0340000000", "phone") },
        { phone: "0340000000" },
      ],
    });
  });
});

describe("stockage KYC", () => {
  beforeEach(() => files.clear());

  it("stocke le fichier chiffré et le relit en clair", async () => {
    const { saveKycFile, readKycFile } = await import("@/lib/kyc/kyc-storage");
    const scan = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from("scan CIN")]);

    const storedName = await saveKycFile(USER_ID, scan, "image/jpeg");

    expect(storedName).toMatch(/\.jpg\.enc$/);
    const stored = files.get(`kyc/${USER_ID}/${storedName}`)!;
    expect(stored.includes(Buffer.from("scan CIN"))).toBe(false);
    expect((await readKycFile(USER_ID, storedName)).equals(scan)).toBe(true);
  });

  it("relit un fichier antérieur au chiffrement, puis le chiffre", async () => {
    const { encryptLegacyKycFile, readKycFile } = await import("@/lib/kyc/kyc-storage");
    const scan = Buffer.from("%PDF-1.7 ancien scan");
    files.set(`kyc/${USER_ID}/legacy.pdf`, scan);

    expect((await readKycFile(USER_ID, "legacy.pdf")).equals(scan)).toBe(true);

    const storedName = await encryptLegacyKycFile(USER_ID, "legacy.pdf");

    expect(storedName).toBe("legacy.pdf.enc");
    expect(files.get(`kyc/${USER_ID}/legacy.pdf.enc`)!.includes(Buffer.from("ancien scan"))).toBe(false);
    expect((await readKycFile(USER_ID, storedName)).equals(scan)).toBe(true);
  });
});
