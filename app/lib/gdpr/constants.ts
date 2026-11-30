/** Libellé public d’un compte anonymisé (droit à l’effacement). */
export const DELETED_ACCOUNT_DISPLAY_NAME = "Compte supprimé";

/** Confirmation textuelle exigée côté API / UI avant suppression. */
export const DELETE_ACCOUNT_CONFIRMATION = "SUPPRIMER";

export function deletedAccountEmail(userId: string): string {
  return `deleted.${userId}@tairo.invalid`;
}

export function isDeletedAccountEmail(email: string): boolean {
  return email.startsWith("deleted.") && email.endsWith("@tairo.invalid");
}
