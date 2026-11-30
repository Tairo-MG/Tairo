import crypto from "crypto";
import bcrypt from "bcryptjs";
import prisma from "@/lib/prisma";
import { getBcryptRounds } from "@/lib/env";
import { deleteAvatarFiles } from "@/lib/media/avatar-storage";
import { deleteKycFile } from "@/lib/kyc/kyc-storage";
import { deletePortfolioItemFiles } from "@/lib/portfolio/portfolio-storage";
import { deleteListingCoverFiles } from "@/lib/listings/listing-cover-storage";
import { deleteAllEquipmentPhotos } from "@/lib/storage/equipment-storage";
import { deleteServerPerson } from "@/lib/posthog-server";
import {
  DELETED_ACCOUNT_DISPLAY_NAME,
  deletedAccountEmail,
} from "@/lib/gdpr/constants";

const TERMINAL_BOOKING_STATUSES = ["COMPLETED", "CANCELLED"] as const;
const TERMINAL_RENTAL_STATUSES = ["COMPLETED", "CANCELLED"] as const;

export class AccountDeletionBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AccountDeletionBlockedError";
  }
}

export async function assertAccountDeletable(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, deletedAt: true },
  });

  if (!user || user.deletedAt) {
    throw new AccountDeletionBlockedError("Compte introuvable");
  }

  if (user.role === "ADMIN") {
    throw new AccountDeletionBlockedError(
      "Un compte administrateur ne peut pas être supprimé depuis l’espace personnel"
    );
  }

  const [activeBookings, activeRentals] = await Promise.all([
    prisma.booking.count({
      where: {
        OR: [{ clientId: userId }, { providerId: userId }],
        status: { notIn: [...TERMINAL_BOOKING_STATUSES] },
      },
    }),
    prisma.rentalBooking.count({
      where: {
        OR: [{ renterId: userId }, { ownerId: userId }],
        status: { notIn: [...TERMINAL_RENTAL_STATUSES] },
      },
    }),
  ]);

  if (activeBookings > 0 || activeRentals > 0) {
    throw new AccountDeletionBlockedError(
      "Terminez ou annulez vos réservations en cours avant de supprimer le compte"
    );
  }
}

/**
 * Droit à l’effacement : anonymise le User (FK Restrict conservées pour
 * factures / historique), purge satellites + fichiers, redige les messages.
 */
export async function deleteUserAccount(userId: string): Promise<void> {
  await assertAccountDeletable(userId);

  const [kycDocs, portfolioItems, services, requests, equipment] =
    await Promise.all([
      prisma.providerKycDocument.findMany({
        where: { userId },
        select: { storedName: true },
      }),
      prisma.providerPortfolioItem.findMany({
        where: { providerId: userId },
        select: { id: true },
      }),
      prisma.service.findMany({
        where: { providerId: userId },
        select: { id: true },
      }),
      prisma.serviceRequest.findMany({
        where: { clientId: userId },
        select: { id: true },
      }),
      prisma.equipmentItem.findMany({
        where: { ownerId: userId },
        select: { id: true },
      }),
    ]);

  await deleteAvatarFiles(userId).catch(() => undefined);
  await Promise.all(
    kycDocs.map((doc) =>
      deleteKycFile(userId, doc.storedName).catch(() => undefined)
    )
  );
  await Promise.all(
    portfolioItems.map((item) =>
      deletePortfolioItemFiles(item.id).catch(() => undefined)
    )
  );
  await Promise.all(
    services.map((s) =>
      deleteListingCoverFiles("service", s.id).catch(() => undefined)
    )
  );
  await Promise.all(
    requests.map((r) =>
      deleteListingCoverFiles("request", r.id).catch(() => undefined)
    )
  );
  await Promise.all(
    equipment.map((e) =>
      deleteAllEquipmentPhotos(e.id).catch(() => undefined)
    )
  );

  const unusablePassword = await bcrypt.hash(
    crypto.randomBytes(32).toString("hex"),
    getBcryptRounds()
  );
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await tx.message.updateMany({
      where: { senderId: userId },
      data: { body: "[message supprimé]" },
    });
    await tx.portfolioItemComment.updateMany({
      where: { authorId: userId },
      data: { body: "[commentaire supprimé]" },
    });
    await tx.review.updateMany({
      where: { authorId: userId },
      data: { comment: null },
    });
    await tx.requestResponse.updateMany({
      where: { providerId: userId },
      data: { message: "[proposition retirée]" },
    });

    await tx.service.updateMany({
      where: { providerId: userId },
      data: {
        available: false,
        featuredOnHomepage: false,
        featuredOnHomepageAt: null,
        coverImageMime: null,
      },
    });
    await tx.serviceRequest.updateMany({
      where: { clientId: userId },
      data: { open: false, coverImageMime: null },
    });
    await tx.equipmentItem.updateMany({
      where: { ownerId: userId },
      data: { status: "ARCHIVED", photoKeys: [] },
    });
    await tx.course.updateMany({
      where: { createdById: userId },
      data: { status: "ARCHIVED" },
    });

    await tx.providerPortfolioItem.deleteMany({ where: { providerId: userId } });
    await tx.providerKycDocument.deleteMany({ where: { userId } });
    await tx.providerSubscription.deleteMany({ where: { providerId: userId } });
    await tx.providerSubscriptionPayment.updateMany({
      where: { providerId: userId },
      data: { phone: "0000000000" },
    });
    await tx.emailOtp.deleteMany({ where: { userId } });
    await tx.passwordResetToken.deleteMany({ where: { userId } });
    await tx.notification.deleteMany({ where: { userId } });
    await tx.notificationOutbox.deleteMany({ where: { userId } });
    await tx.pushSubscription.deleteMany({ where: { userId } });
    await tx.courseEnrollment.deleteMany({ where: { userId } });
    await tx.lessonProgress.deleteMany({ where: { userId } });
    await tx.lessonVideoView.deleteMany({ where: { userId } });

    await tx.user.update({
      where: { id: userId },
      data: {
        name: DELETED_ACCOUNT_DISPLAY_NAME,
        email: deletedAccountEmail(userId),
        password: unusablePassword,
        phone: null,
        phoneHash: null,
        avatar: null,
        bio: null,
        nif: null,
        stat: null,
        rcs: null,
        companyName: null,
        companyAddress: null,
        providerAddress: null,
        providerCityId: null,
        emailVerified: false,
        emailVerifiedAt: null,
        notifyEmail: false,
        notifyPush: false,
        kycStatus: "NOT_STARTED",
        kycSubmittedAt: null,
        featuredOnHomepage: false,
        featuredOnHomepageAt: null,
        suspendedAt: now,
        deletedAt: now,
        failedLoginAttempts: 0,
        loginLockedAt: null,
        tokenVersion: { increment: 1 },
      },
    });
  });

  await deleteServerPerson(userId).catch(() => undefined);
}
