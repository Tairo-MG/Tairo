import prisma from "@/lib/prisma";
import { activeSubscriptionWhere } from "@/lib/featured-home";
import { isEntrepriseIndividuelle } from "@/lib/provider-legal";
import { getProviderRatingMap } from "@/lib/rating-sort-search";

export const SUBSCRIBED_SUGGESTIONS_LIMIT = 8;

/** Prestataires abonnés pour la section « Nos suggestions » (hors tri recherche). */
export async function getSubscribedProviderSuggestions(
  limit = SUBSCRIBED_SUGGESTIONS_LIMIT
) {
  const rows = await prisma.user.findMany({
    where: {
      role: "PROVIDER",
      kycStatus: "APPROVED",
      ...activeSubscriptionWhere(),
    },
    orderBy: [
      { featuredOnHomepage: "desc" },
      { featuredOnHomepageAt: "desc" },
      { name: "asc" },
    ],
    take: limit,
    select: {
      id: true,
      name: true,
      avatar: true,
      bio: true,
      nif: true,
      stat: true,
      rcs: true,
      _count: { select: { services: { where: { available: true } } } },
    },
  });

  const ratings = await getProviderRatingMap(rows.map((p) => p.id));

  return rows.map((p) => {
    const rating = ratings.get(p.id) ?? {
      averageRating: null,
      reviewCount: 0,
    };
    return {
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      bio: p.bio,
      serviceCount: p._count.services,
      isEntrepriseIndividuelle: isEntrepriseIndividuelle(p),
      ...rating,
    };
  });
}

export async function loadVerifiedProvidersDirectory(take = 60) {
  const rows = await prisma.user.findMany({
    where: {
      role: { in: ["PROVIDER", "ADMIN"] },
      kycStatus: "APPROVED",
      services: { some: { available: true } },
    },
    orderBy: { updatedAt: "desc" },
    take,
    select: {
      id: true,
      name: true,
      avatar: true,
      bio: true,
      nif: true,
      stat: true,
      rcs: true,
      services: {
        where: { available: true },
        take: 1,
        select: { category: true, location: true },
      },
    },
  });

  const ratings = await getProviderRatingMap(rows.map((p) => p.id));

  return rows.map((p) => {
    const rating = ratings.get(p.id) ?? {
      averageRating: null,
      reviewCount: 0,
    };
    const primary = p.services[0];
    return {
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      bio: p.bio,
      isEntrepriseIndividuelle: isEntrepriseIndividuelle(p),
      category: primary?.category ?? null,
      location: primary?.location ?? null,
      ...rating,
    };
  });
}
