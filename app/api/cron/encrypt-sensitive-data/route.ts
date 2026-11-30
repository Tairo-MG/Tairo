import { NextRequest, NextResponse } from "next/server";
import { requireCronSecret } from "@/lib/cron-auth";
import { withApiHandler } from "@/lib/api-handler";
import { encryptExistingSensitiveData } from "@/lib/crypto/encrypt-existing-data";

export const dynamic = "force-dynamic";

async function handle(req: NextRequest) {
  const auth = requireCronSecret(req);
  if (!auth.ok) return auth.response;

  const result = await encryptExistingSensitiveData();
  const message = result.done
    ? "Aucune donnée sensible en clair"
    : result.failed > 0
      ? `${result.failed} élément(s) non chiffré(s) — voir les journaux serveur`
      : "Lot chiffré — relancer jusqu'à done: true";

  return NextResponse.json({
    message,
    ...result,
    ranAt: new Date().toISOString(),
  });
}

export const GET = withApiHandler("GET /api/cron/encrypt-sensitive-data", handle);
export const POST = withApiHandler("POST /api/cron/encrypt-sensitive-data", handle);
