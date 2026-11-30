import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import prisma from "@/lib/prisma";
import { requireAuthOrThrow } from "@/lib/auth";
import {
  parseBody,
  parseJsonBody,
  patchUserProfileSchema,
  deleteAccountSchema,
} from "@/lib/api-schemas";
import { withApiHandler, throwNotFound } from "@/lib/api-handler";
import { isProfessionalClient } from "@/lib/client-kind";
import { userPhoneWhere } from "@/lib/crypto/prisma-encryption";
import { MG_PHONE_DUPLICATE, MG_PHONE_REQUIRED } from "@/lib/phone";
import {
  AccountDeletionBlockedError,
  deleteUserAccount,
} from "@/lib/gdpr/delete-account";
import { getAuthCookieName, getAuthCookieOptions } from "@/lib/auth/auth-cookie";
import {
  generateCsrfToken,
  getCsrfCookieName,
  getCsrfCookieOptions,
} from "@/lib/auth/csrf";
import { API_RATE_LIMITS, enforceRateLimit } from "@/lib/rate-limit";
import { logSecurityEventFromRequest } from "@/lib/security-audit";

const userSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  phone: true,
  avatar: true,
  bio: true,
  nif: true,
  stat: true,
  rcs: true,
  clientKind: true,
  companyName: true,
  companyAddress: true,
  emailVerified: true,
  emailVerifiedAt: true,
  notifyEmail: true,
  notifyPush: true,
  createdAt: true,
};

// GET - Profil complet
export const GET = withApiHandler("GET /api/users/me", async (req) => {
  const auth = await requireAuthOrThrow(req);

  const user = await prisma.user.findUnique({
    where: { id: auth.userId },
    select: userSelect,
  });

  if (!user) {
    throwNotFound("Utilisateur introuvable");
  }

  return NextResponse.json({ user });
});

// PATCH - Mettre à jour le profil
export const PATCH = withApiHandler("PATCH /api/users/me", async (req) => {
  const auth = await requireAuthOrThrow(req);

  const json = await parseJsonBody(req);
  if (!json.ok) return json.response;

  const parsed = parseBody(patchUserProfileSchema, json.body);
  if (!parsed.ok) return parsed.response;

  const current = await prisma.user.findUnique({
    where: { id: auth.userId },
    select: { role: true, clientKind: true },
  });

  if (!current) {
    throwNotFound("Utilisateur introuvable");
  }

  const {
    name,
    phone,
    bio,
    nif,
    stat,
    rcs,
    companyName,
    companyAddress,
  } = parsed.data;
  const professional = isProfessionalClient(current);
  const canEditLegal =
    professional || auth.role === "PROVIDER" || auth.role === "ADMIN";

  if (phone === null) {
    return NextResponse.json({ error: MG_PHONE_REQUIRED }, { status: 400 });
  }

  if (phone) {
    const taken = await prisma.user.findFirst({
      where: { ...userPhoneWhere(phone), id: { not: auth.userId } },
      select: { id: true },
    });
    if (taken) {
      return NextResponse.json({ error: MG_PHONE_DUPLICATE }, { status: 400 });
    }
  }

  if (
    professional &&
    (nif === null || stat === null || rcs === null || companyAddress === null)
  ) {
    return NextResponse.json(
      { error: "NIF, STAT, RCS et adresse sociale sont obligatoires" },
      { status: 400 }
    );
  }

  const nextCompanyName = professional
    ? companyName ?? name
    : undefined;

  const user = await prisma.user.update({
    where: { id: auth.userId },
    data: {
      ...(name !== undefined && !professional && { name }),
      ...(nextCompanyName !== undefined && {
        name: nextCompanyName,
        companyName: nextCompanyName,
      }),
      ...(phone !== undefined && { phone }),
      ...(bio !== undefined && { bio }),
      ...(canEditLegal && nif !== undefined && { nif }),
      ...(canEditLegal && stat !== undefined && { stat }),
      ...(canEditLegal && rcs !== undefined && { rcs }),
      ...(professional &&
        companyAddress !== undefined && { companyAddress }),
    },
    select: userSelect,
  });

  return NextResponse.json({ message: "Profil mis à jour", user });
});

// DELETE - Droit à l’effacement (anonymisation + purge)
export const DELETE = withApiHandler("DELETE /api/users/me", async (req) => {
  const auth = await requireAuthOrThrow(req);

  const rateLimited = await enforceRateLimit(
    req,
    "account-delete",
    API_RATE_LIMITS.accountDelete,
    { userId: auth.userId }
  );
  if (rateLimited) return rateLimited;

  const json = await parseJsonBody(req);
  if (!json.ok) return json.response;

  const parsed = parseBody(deleteAccountSchema, json.body);
  if (!parsed.ok) return parsed.response;

  const user = await prisma.user.findUnique({
    where: { id: auth.userId },
    select: { password: true, deletedAt: true },
  });

  if (!user || user.deletedAt) {
    throwNotFound("Utilisateur introuvable");
  }

  const passwordOk = await bcrypt.compare(parsed.data.password, user.password);
  if (!passwordOk) {
    return NextResponse.json(
      { error: "Mot de passe incorrect" },
      { status: 401 }
    );
  }

  try {
    await deleteUserAccount(auth.userId);
  } catch (err) {
    if (err instanceof AccountDeletionBlockedError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    throw err;
  }

  logSecurityEventFromRequest("account.deleted", req, {
    userId: auth.userId,
  });

  const response = NextResponse.json({
    message: "Compte supprimé. Vos données personnelles ont été effacées.",
  });
  response.cookies.set(getAuthCookieName(), "", getAuthCookieOptions(0));
  response.cookies.set(getCsrfCookieName(), "", getCsrfCookieOptions(0));
  response.cookies.set(
    getCsrfCookieName(),
    generateCsrfToken(),
    getCsrfCookieOptions()
  );
  return response;
});
