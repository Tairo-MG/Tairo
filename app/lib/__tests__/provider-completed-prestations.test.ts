import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ default: {} }));

import { completedPrestationsLabel } from "@/lib/provider-completed-prestations";

describe("libellé des prestations terminées", () => {
  it("accorde au singulier uniquement pour 1", () => {
    expect(completedPrestationsLabel(0)).toBe("0 prestations terminées");
    expect(completedPrestationsLabel(1)).toBe("1 prestation terminée");
    expect(completedPrestationsLabel(12)).toBe("12 prestations terminées");
  });
});
