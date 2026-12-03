import { AsyncLocalStorage } from "node:async_hooks";
import type { NextRequest } from "next/server";
import type { PoolClient } from "pg";
import type { JwtPayload } from "@/lib/auth/jwt";
import { resolveActiveAuth } from "@/lib/auth/active-session";

export type RlsContext =
  | { mode: "anonymous" }
  | { mode: "user"; userId: string; role: string }
  | { mode: "bypass" };

/** Contexte RLS + JWT déjà validé pour la requête courante. */
export type RequestAuthState = {
  rls: RlsContext;
  auth: JwtPayload | null;
};

const rlsStorage = new AsyncLocalStorage<RlsContext>();
const requestAuthStorage = new AsyncLocalStorage<RequestAuthState>();

export const ANONYMOUS_RLS: RlsContext = { mode: "anonymous" };
export const BYPASS_RLS: RlsContext = { mode: "bypass" };

export function getRlsContext(): RlsContext {
  return rlsStorage.getStore() ?? ANONYMOUS_RLS;
}

export function rlsContextFromAuth(auth: JwtPayload | null): RlsContext {
  if (!auth) return ANONYMOUS_RLS;
  return { mode: "user", userId: auth.userId, role: auth.role };
}

export function runWithRls<T>(ctx: RlsContext, fn: () => Promise<T>): Promise<T> {
  return rlsStorage.run(ctx, fn);
}

/** JWT résolu pour cette requête, ou `undefined` si pas encore calculé. */
export function getCachedRequestAuth(): JwtPayload | null | undefined {
  const state = requestAuthStorage.getStore();
  if (!state) return undefined;
  return state.auth;
}

export function runWithRequestAuth<T>(
  state: RequestAuthState,
  fn: () => Promise<T>
): Promise<T> {
  return requestAuthStorage.run(state, () => runWithRls(state.rls, fn));
}

export async function withRequestRls<T>(
  req: NextRequest,
  fn: () => Promise<T>
): Promise<T> {
  const state = await resolveRequestAuth(
    req.url,
    req.headers.get("cookie") ?? undefined
  );
  return runWithRequestAuth(state, fn);
}

export function withBypassRls<T>(fn: () => Promise<T>): Promise<T> {
  return runWithRls(BYPASS_RLS, fn);
}

export function withAnonymousRls<T>(fn: () => Promise<T>): Promise<T> {
  return runWithRls(ANONYMOUS_RLS, fn);
}

const AUTH_BYPASS_PATHS = [
  "/api/auth/login",
  "/api/auth/register",
  "/api/auth/forgot-password",
  "/api/auth/reset-password",
  "/api/auth/email/send-otp",
  "/api/auth/email/verify-otp",
];

/** Chemins sans session DB (assets Next, favicon, etc.). */
export function isAuthExemptPath(pathname: string): boolean {
  if (pathname.startsWith("/_next/")) return true;
  if (pathname === "/favicon.ico" || pathname.startsWith("/favicon.")) return true;
  if (pathname === "/robots.txt" || pathname === "/sitemap.xml") return true;
  return /\.(?:ico|png|jpe?g|gif|webp|svg|css|js|map|txt|woff2?)$/i.test(
    pathname
  );
}

function parseCookieHeader(header: string | undefined): Record<string, string> {
  if (!header) return {};

  return Object.fromEntries(
    header.split(";").map((part) => {
      const trimmed = part.trim();
      const eq = trimmed.indexOf("=");
      if (eq === -1) return [trimmed, ""];
      const key = trimmed.slice(0, eq);
      const value = trimmed.slice(eq + 1);
      try {
        return [key, decodeURIComponent(value)];
      } catch {
        return [key, value];
      }
    })
  );
}

function pathnameFromUrl(url: string | undefined): string {
  try {
    return new URL(url ?? "/", "http://localhost").pathname;
  } catch {
    return url ?? "/";
  }
}

/**
 * Résout auth + RLS une seule fois par requête HTTP.
 * Les appels imbriqués (server.ts puis withApiHandler) réutilisent le résultat.
 */
export async function resolveRequestAuth(
  url: string | undefined,
  cookieHeader: string | undefined
): Promise<RequestAuthState> {
  const existing = requestAuthStorage.getStore();
  if (existing) return existing;

  const pathname = pathnameFromUrl(url);

  if (pathname.startsWith("/api/cron/")) {
    return { rls: BYPASS_RLS, auth: null };
  }

  if (isAuthExemptPath(pathname)) {
    return { rls: ANONYMOUS_RLS, auth: null };
  }

  const bypassRls = AUTH_BYPASS_PATHS.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`)
  );

  const token = parseCookieHeader(cookieHeader).token;
  if (!token) {
    return { rls: bypassRls ? BYPASS_RLS : ANONYMOUS_RLS, auth: null };
  }

  const auth = await resolveActiveAuth(token);
  return {
    rls: bypassRls ? BYPASS_RLS : rlsContextFromAuth(auth),
    auth,
  };
}

/** @deprecated Préférer `resolveRequestAuth` (cache la session pour la requête). */
export async function resolveRlsContextFromRequest(
  url: string | undefined,
  cookieHeader: string | undefined
): Promise<RlsContext> {
  return (await resolveRequestAuth(url, cookieHeader)).rls;
}

type RlsTaggedClient = PoolClient & { __tairoRlsKey?: string };

function rlsCacheKey(ctx: RlsContext): string {
  if (ctx.mode === "user") return `user:${ctx.userId}:${ctx.role}`;
  return ctx.mode;
}

/** Pose les variables de session RLS ; saute si déjà posées sur cette connexion. */
export async function applyRlsToPgClient(client: PoolClient): Promise<void> {
  try {
    const ctx = getRlsContext();
    const key = rlsCacheKey(ctx);
    const tagged = client as RlsTaggedClient;
    if (tagged.__tairoRlsKey === key) return;

    if (ctx.mode === "bypass") {
      await client.query(
        `SELECT set_config('app.bypass_rls', 'true', false),
                set_config('app.user_id', '', false),
                set_config('app.user_role', '', false)`
      );
    } else if (ctx.mode === "anonymous") {
      await client.query(
        `SELECT set_config('app.bypass_rls', 'false', false),
                set_config('app.user_id', '', false),
                set_config('app.user_role', '', false)`
      );
    } else {
      await client.query(
        `SELECT set_config('app.bypass_rls', 'false', false),
                set_config('app.user_id', $1, false),
                set_config('app.user_role', $2, false)`,
        [ctx.userId, ctx.role]
      );
    }

    tagged.__tairoRlsKey = key;
  } catch (error) {
    console.error(
      "[RLS] Impossible d'appliquer le contexte sur la connexion pg:",
      error
    );
    throw error;
  }
}
