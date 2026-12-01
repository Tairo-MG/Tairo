import type { Metadata } from "next";
import Link from "next/link";
import ContactProviderButton from "@/components/messages/ContactProviderButton";
import prisma from "@/lib/prisma";
import JsonLdScripts from "@/components/seo/JsonLdScripts";
import { buildPageMetadata } from "@/lib/seo";
import { SEO_SCHEMA_PATHS } from "@/lib/seo-schema-routes";
import UserAvatar from "@/components/profile/UserAvatar";
import EntrepriseIndividuelleBadge from "@/components/profile/EntrepriseIndividuelleBadge";
import ProviderPortfolioPublic from "@/components/portfolio/ProviderPortfolioPublic";
import { MapPinIcon, StarIcon } from "@/components/ui/app-icons";
import {
  portfolioItemInclude,
  serializePortfolioItem,
} from "@/lib/portfolio/portfolio-serialize";
import { withEiFlag } from "@/lib/provider-legal";
import {
  completedPrestationsLabel,
  countCompletedPrestations,
} from "@/lib/provider-completed-prestations";

export const revalidate = 300;

interface PageProps {
  params: Promise<{ id: string }>;
}

async function loadProvider(id: string) {
  const provider = await prisma.user.findUnique({
    where: { id, role: { in: ["PROVIDER", "ADMIN"] } },
    select: {
      id: true,
      name: true,
      avatar: true,
      bio: true,
      emailVerified: true,
      kycStatus: true,
      nif: true,
      stat: true,
      rcs: true,
      createdAt: true,
      services: {
        where: { available: true },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          title: true,
          description: true,
          price: true,
          category: true,
          location: true,
        },
      },
    },
  });

  if (!provider) return null;

  const services =
    provider.kycStatus === "APPROVED" ? provider.services : [];

  const [reviews, completedPrestations] = await Promise.all([
    prisma.review.findMany({
      where: { targetId: id },
      orderBy: { createdAt: "desc" },
      take: 20,
      include: {
        author: { select: { id: true, name: true, avatar: true } },
      },
    }),
    countCompletedPrestations(id),
  ]);

  const averageRating =
    reviews.length > 0
      ? Math.round(
          (reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length) * 10
        ) / 10
      : 0;

  const portfolioRows = await prisma.providerPortfolioItem.findMany({
    where: { providerId: id },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
    include: portfolioItemInclude,
  });

  return {
    provider: { ...withEiFlag(provider), services },
    portfolio: portfolioRows.map(serializePortfolioItem),
    reviews,
    averageRating,
    totalReviews: reviews.length,
    completedPrestations,
    identityVerified: provider.kycStatus === "APPROVED",
  };
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const data = await loadProvider(id);
  if (!data) return { title: "Prestataire introuvable" };

  const description =
    data.provider.bio ??
    `Services proposés par ${data.provider.name} à Madagascar. Consultez le profil, les avis et le portfolio.`;

  return buildPageMetadata({
    title: `${data.provider.name} — Prestataire vérifié`,
    description,
    path: `/providers/${id}`,
    type: "profile",
  });
}

export default async function ProviderProfilePage({ params }: PageProps) {
  const { id } = await params;
  const data = await loadProvider(id);

  if (!data) {
    return (
      <div className="min-h-screen bg-background">
        <div className="max-w-4xl mx-auto px-4 py-20 text-center">
          <p className="text-red-500 mb-4">Prestataire introuvable</p>
          <Link href="/services" className="text-brand-600 hover:underline">
            Voir les services
          </Link>
        </div>
      </div>
    );
  }

  const {
    provider,
    portfolio,
    reviews,
    averageRating,
    totalReviews,
    completedPrestations,
    identityVerified,
  } = data;

  return (
    <div className="min-h-screen bg-background">
      <JsonLdScripts paths={SEO_SCHEMA_PATHS.provider(id)} />

      <div className="max-w-4xl mx-auto px-4 py-10">
        <div className="bg-card rounded-2xl border border-border shadow-sm p-8 mb-6">
          <div className="flex items-start gap-4">
            <UserAvatar
              name={provider.name}
              avatar={provider.avatar}
              size="lg"
            />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold text-foreground">{provider.name}</h1>
                {provider.isEntrepriseIndividuelle ? (
                  <EntrepriseIndividuelleBadge />
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2 mt-1">
                {provider.emailVerified && (
                  <span className="text-xs text-brand-600 font-medium">
                    ✓ Email vérifié
                  </span>
                )}
                {identityVerified && (
                  <span className="text-xs text-brand-700 font-medium bg-brand-50 px-2 py-0.5 rounded-full">
                    ✓ Identité vérifiée
                  </span>
                )}
              </div>
              {totalReviews > 0 && (
                <p className="text-sm text-muted-foreground mt-1">
                  <StarIcon className="text-amber-500" /> {averageRating} ({totalReviews} avis)
                </p>
              )}
              <p className="text-sm text-muted-foreground mt-1">
                {completedPrestationsLabel(completedPrestations)}
              </p>
              {provider.bio && (
                <p className="text-muted-foreground mt-3 leading-relaxed">{provider.bio}</p>
              )}
              <div className="mt-4">
                <ContactProviderButton providerId={provider.id} />
              </div>
            </div>
          </div>
        </div>

        <ProviderPortfolioPublic
          providerId={provider.id}
          initialItems={portfolio}
        />

        <section className="mb-8">
          <h2 className="text-lg font-semibold text-foreground mb-4">
            Services proposés ({provider.services.length})
          </h2>
          {provider.services.length === 0 ? (
            <p className="text-muted-foreground text-sm">Aucun service en ligne</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {provider.services.map((service) => (
                <Link
                  key={service.id}
                  href={`/services/${service.id}`}
                  className="bg-card rounded-xl border border-border p-5 hover:border-brand-200 transition-colors"
                >
                  <span className="text-xs bg-brand-50 text-brand-700 px-2 py-0.5 rounded-full">
                    {service.category}
                  </span>
                  <h3 className="font-semibold text-foreground mt-2">{service.title}</h3>
                  <p className="text-brand-600 font-bold text-sm mt-2">
                    {service.price.toLocaleString("fr-MG")} Ar
                  </p>
                  <p className="text-muted-foreground text-xs mt-1"><MapPinIcon /> {service.location}</p>
                </Link>
              ))}
            </div>
          )}
        </section>

        {reviews.length > 0 && (
          <section>
            <h2 className="text-lg font-semibold text-foreground mb-4">Avis clients</h2>
            <div className="flex flex-col gap-3">
              {reviews.map((review) => (
                <div
                  key={review.id}
                  className="bg-card rounded-xl border border-border p-4"
                >
                  <div className="flex justify-between items-center mb-1">
                    <span className="font-medium text-foreground text-sm">
                      {review.author.name}
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-yellow-400">
                      {Array.from({ length: review.rating }, (_, i) => (
                        <StarIcon key={i} />
                      ))}
                    </span>
                  </div>
                  {review.comment && (
                    <p className="text-muted-foreground text-sm">{review.comment}</p>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
