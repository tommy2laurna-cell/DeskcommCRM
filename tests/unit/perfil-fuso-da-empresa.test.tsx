import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const { user, org } = vi.hoisted(() => ({
  user: { email: "ana@ejemplo.test", full_name: "Ana", avatar_url: null, locale: null, idioma: "es", timezone: null as string | null },
  org: { timezone: "America/Montevideo" as string | null, id: "" },
}));

vi.mock("@/lib/auth/server", () => ({
  requireAuth: async () => user,
  resolveActiveOrg: async () => ({ orgId: "org-1" }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({
      select: () => ({
        eq: (_: string, id: string) => {
          org.id = id;
          return { maybeSingle: async () => ({ data: org.timezone ? { timezone: org.timezone } : null }) };
        },
      }),
    }),
  }),
}));
vi.mock("@/app/app/settings/profile/_form", () => ({
  ProfileForm: ({ initialTimezone }: { initialTimezone: string }) => <output>{initialTimezone}</output>,
}));

import ProfilePage from "@/app/app/settings/profile/page";

describe("huso del perfil sin preferencia guardada", () => {
  beforeEach(() => {
    user.timezone = null;
    org.timezone = "America/Montevideo";
  });

  it("propone el de la organización activa", async () => {
    render(await ProfilePage());
    expect(screen.getByRole("status")).toHaveTextContent("America/Montevideo");
    expect(org.id).toBe("org-1");
  });

  it("respeta el que la persona ya eligió", async () => {
    user.timezone = "America/Santiago";
    render(await ProfilePage());
    expect(screen.getByRole("status")).toHaveTextContent("America/Santiago");
  });

  it("sin dato de la organización propone Argentina", async () => {
    org.timezone = null;
    render(await ProfilePage());
    expect(screen.getByRole("status")).toHaveTextContent("America/Argentina/Buenos_Aires");
  });
});
