import { NextResponse } from "next/server";
import { requireAuthOrThrow } from "@/lib/auth";
import { withApiHandler, throwNotFound } from "@/lib/api-handler";
import { exportAccountData } from "@/lib/gdpr/export-account-data";
import { API_RATE_LIMITS, enforceRateLimit } from "@/lib/rate-limit";
import { logSecurityEventFromRequest } from "@/lib/security-audit";

export const dynamic = "force-dynamic";

export const GET = withApiHandler("GET /api/users/me/export", async (req) => {
  const auth = await requireAuthOrThrow(req);

  const rateLimited = await enforceRateLimit(
    req,
    "account-export",
    API_RATE_LIMITS.accountExport,
    { userId: auth.userId }
  );
  if (rateLimited) return rateLimited;

  const data = await exportAccountData(auth.userId);
  if (!data) {
    throwNotFound("Utilisateur introuvable");
  }

  logSecurityEventFromRequest("account.exported", req, {
    userId: auth.userId,
  });

  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(data, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="tairo-mes-donnees-${stamp}.json"`,
      "Cache-Control": "private, no-store",
    },
  });
});
