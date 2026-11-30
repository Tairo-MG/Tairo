import { describe, expect, it } from "vitest";
import {
  DELETE_ACCOUNT_CONFIRMATION,
  DELETED_ACCOUNT_DISPLAY_NAME,
  deletedAccountEmail,
  isDeletedAccountEmail,
} from "@/lib/gdpr/constants";
import { deleteAccountSchema } from "@/lib/schemas/misc";

describe("gdpr account helpers", () => {
  it("construit un email d’anonymisation stable et reconnaissable", () => {
    const email = deletedAccountEmail("cmb1x2y3z4a5b6c7d8e9f0g1h");
    expect(email).toBe("deleted.cmb1x2y3z4a5b6c7d8e9f0g1h@tairo.invalid");
    expect(isDeletedAccountEmail(email)).toBe(true);
    expect(isDeletedAccountEmail("user@example.com")).toBe(false);
    expect(DELETED_ACCOUNT_DISPLAY_NAME).toBe("Compte supprimé");
  });

  it("exige le mot de passe et la confirmation SUPPRIMER", () => {
    expect(
      deleteAccountSchema.safeParse({
        password: "secret",
        confirmation: DELETE_ACCOUNT_CONFIRMATION,
      }).success
    ).toBe(true);
    expect(
      deleteAccountSchema.safeParse({
        password: "secret",
        confirmation: "supprimer",
      }).success
    ).toBe(false);
    expect(
      deleteAccountSchema.safeParse({
        password: "",
        confirmation: DELETE_ACCOUNT_CONFIRMATION,
      }).success
    ).toBe(false);
  });
});
