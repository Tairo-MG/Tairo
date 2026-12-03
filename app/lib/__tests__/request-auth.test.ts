import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/active-session", () => ({
  resolveActiveAuth: vi.fn(async (token: string | undefined) => {
    if (token !== "valid") return null;
    return {
      userId: "u1",
      email: "a@b.c",
      role: "CLIENT",
      tokenVersion: 1,
    };
  }),
}));

import { resolveRequestAuth } from "@/lib/rls";

describe("resolveRequestAuth", () => {
  it("garde la session sur verify-otp tout en contournant le RLS", async () => {
    const state = await resolveRequestAuth(
      "http://localhost/api/auth/email/verify-otp",
      "token=valid"
    );

    expect(state.rls).toEqual({ mode: "bypass" });
    expect(state.auth?.userId).toBe("u1");
  });

  it("laisse login sans cookie non authentifié", async () => {
    const state = await resolveRequestAuth(
      "http://localhost/api/auth/login",
      undefined
    );

    expect(state).toEqual({ rls: { mode: "bypass" }, auth: null });
  });

  it("refuse un jeton invalide hors des routes d'auth", async () => {
    const state = await resolveRequestAuth(
      "http://localhost/api/bookings",
      "token=nope"
    );

    expect(state).toEqual({ rls: { mode: "anonymous" }, auth: null });
  });
});
