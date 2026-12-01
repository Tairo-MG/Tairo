import prisma from "@/lib/prisma";

/** Libellé public : 0 et 2+ au pluriel, 1 au singulier. */
export function completedPrestationsLabel(count: number): string {
  const formatted = count.toLocaleString("fr-MG");
  const noun = count === 1 ? "prestation terminée" : "prestations terminées";
  return `${formatted} ${noun}`;
}

/**
 * Prestations validées (Booking.status = COMPLETED) d'un prestataire.
 * Passe par app.completed_prestation_count : un visiteur ne peut pas lire
 * les lignes Booking.
 */
export async function countCompletedPrestations(
  providerId: string
): Promise<number> {
  const rows = await prisma.$queryRaw<{ count: number }[]>`
    SELECT app.completed_prestation_count(${providerId}) AS count
  `;
  return rows[0]?.count ?? 0;
}
