import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  settings: { instructions: "Original", apiKey: "private-test-key", theme: "dark" },
  userId: null as string | null,
  upsert: vi.fn(),
  preferences: null as { settings: Record<string, unknown>; updated_at: number } | null,
}));
vi.mock("@/lib/pi/storage", () => ({
  getSettings: () => mocks.settings,
  updateSettings: (patch: Partial<typeof mocks.settings>) => {
    Object.assign(mocks.settings, patch);
  },
  currentWorkspace: () => mocks.userId ?? "",
  getThreads: () => [],
  getMemories: () => [],
  loadMessages: () => [],
  importBackup: vi.fn(),
  exportBackup: () => ({ threads: [], memories: [] }),
  switchWorkspace: vi.fn(),
  subscribeLocal: vi.fn(),
  touchThreadUpdatedAt: vi.fn(),
  addMemories: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getUser: async () => ({
        data: { user: mocks.userId ? { id: mocks.userId, email: "" } : null },
      }),
      onAuthStateChange: vi.fn(),
    },
    from: () => ({
      upsert: mocks.upsert,
      select: (columns?: string) => ({
        eq: () => ({
          order: () => ({ range: async () => ({ data: [], error: null }) }),
          maybeSingle: async () =>
            columns === "settings,updated_at"
              ? { data: mocks.preferences, error: null }
              : { data: null, error: null },
        }),
      }),
    }),
  },
}));

describe("Instruction persistence", () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    mocks.userId = null;
    mocks.settings.instructions = "Original";
    mocks.preferences = null;
    mocks.upsert.mockReset().mockResolvedValue({ error: null });
  });

  it("saves exact instructions locally without requiring sign-in", async () => {
    const service = await import("@/lib/pi/cloud-sync");
    service.startAccountSync();
    await vi.waitFor(async () =>
      expect(await service.saveCustomInstructions("Local edit\n🤍")).toBe("local"),
    );
    expect(mocks.settings.instructions).toBe("Local edit\n🤍");
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("saves signed-in instructions to the owner account without exposing the API key", async () => {
    mocks.userId = "instruction-test-owner";
    const service = await import("@/lib/pi/cloud-sync");
    service.startAccountSync();
    await vi.waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    await expect(service.saveCustomInstructions("Cloud edit exactly as typed")).resolves.toBe(
      "cloud",
    );
    expect(mocks.settings.instructions).toBe("Cloud edit exactly as typed");
    expect(mocks.upsert).toHaveBeenLastCalledWith({
      user_id: "instruction-test-owner",
      settings: { instructions: "Cloud edit exactly as typed", theme: "dark" },
      updated_at: expect.any(Number),
    });
  });

  it("does not report cloud success on failure and preserves the local copy", async () => {
    mocks.userId = "instruction-test-owner";
    const service = await import("@/lib/pi/cloud-sync");
    service.startAccountSync();
    await vi.waitFor(() => expect(mocks.upsert).toHaveBeenCalled());
    mocks.upsert.mockResolvedValue({ error: new Error("Offline") });
    await expect(service.saveCustomInstructions("Keep my failed save")).rejects.toThrow();
    expect(mocks.settings.instructions).toBe("Keep my failed save");
  });

  it("keeps a newer local save instead of letting an older cloud copy overwrite it", async () => {
    mocks.userId = "instruction-test-owner";
    mocks.settings.instructions = "My newest local words";
    localStorage.setItem("pi.instructions-saved.instruction-test-owner", String(Date.now() + 60_000));
    mocks.preferences = {
      settings: { instructions: "Older cloud words", theme: "dark" },
      updated_at: 1_000,
    };
    const service = await import("@/lib/pi/cloud-sync");
    service.startAccountSync();
    await vi.waitFor(() =>
      expect(mocks.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          settings: expect.objectContaining({ instructions: "My newest local words" }),
        }),
      ),
    );
    expect(mocks.settings.instructions).toBe("My newest local words");
  });

  it("applies a newer cloud save from another device and remembers its timestamp", async () => {
    mocks.userId = "instruction-test-owner";
    mocks.settings.instructions = "Older local words";
    localStorage.setItem("pi.instructions-saved.instruction-test-owner", "1000");
    mocks.preferences = {
      settings: { instructions: "Newest words from my tablet", theme: "dark" },
      updated_at: 5_000,
    };
    const service = await import("@/lib/pi/cloud-sync");
    service.startAccountSync();
    await vi.waitFor(() =>
      expect(mocks.settings.instructions).toBe("Newest words from my tablet"),
    );
    expect(localStorage.getItem("pi.instructions-saved.instruction-test-owner")).toBe("5000");
  });

  it("never resets or rewrites saved custom instructions during migration", async () => {
    const { migrateInstructions, DEFAULT_INSTRUCTIONS, INSTRUCTIONS_REVISION_MARKER } = await import(
      "@/lib/pi/preferences"
    );
    const custom = "ABHIRAJ'S SUPREME CUSTOM INSTRUCTIONS — my own saved words\n1. Keep every word.";
    expect(migrateInstructions(custom)).toBe(custom);
    expect(migrateInstructions(DEFAULT_INSTRUCTIONS)).toBe(DEFAULT_INSTRUCTIONS);
    expect(DEFAULT_INSTRUCTIONS.length).toBeLessThanOrEqual(1_700);
    expect(INSTRUCTIONS_REVISION_MARKER).toContain("Brotherhood IST");
    expect(DEFAULT_INSTRUCTIONS).toContain("Brotherhood IST");
    expect(DEFAULT_INSTRUCTIONS).toContain('NEVER mention "Peth", "map readings", GPS or map pins');
    expect(DEFAULT_INSTRUCTIONS).toContain("Rajgurunagar");
    expect(DEFAULT_INSTRUCTIONS).toContain("Chhatrapati Shivaji Maharaj, Sant Tukaram Maharaj, Sant Namdev Maharaj, Gautama Buddha & Dr. B. R. Ambedkar");
    expect(DEFAULT_INSTRUCTIONS).toContain("NEVER numbered lists (1, 2, 3, 4) or uninvited lectures");
    expect(DEFAULT_INSTRUCTIONS).toContain("Action:/Reaction:/Tone:/Response: labels");
  });
});
