import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  settings: { instructions: "Original", apiKey: "private-test-key", theme: "dark" },
  userId: null as string | null,
  upsert: vi.fn(),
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
      select: () => ({
        eq: () => ({
          order: () => ({ range: async () => ({ data: [], error: null }) }),
          maybeSingle: async () => ({ data: null, error: null }),
        }),
      }),
    }),
  },
}));

describe("Instruction persistence", () => {
  beforeEach(() => {
    vi.resetModules();
    mocks.userId = null;
    mocks.settings.instructions = "Original";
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
});
