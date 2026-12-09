import { describe, expect, it } from "vitest";
import { proveOwnerGone } from "./owner-proof.js";
import { currentProcessSpaceHash } from "./controller-process-identity.js";

// Windows: runs stamped with the "unknown" PID space before win32 had one must
// still be provable from their PID and start time on a single-host server.
const SPACE = "a".repeat(32);
const probe = (over: Record<string, unknown> = {}) => ({
  platform: "win32" as NodeJS.Platform, deployment: null, bootId: "current-boot", host: "pc", processSpace: SPACE,
  pidExists: () => false, processGroupExists: () => false, readStartedAt: async (): Promise<Date | null> => null,
  controllerInstance: async () => null, ...over,
});
const stamp = (over: Record<string, unknown> = {}) => ({
  kind: "local", scope: "legacy_run_process", generation: null, host: null, processSpace: "unknown",
  bootId: null, pid: 484, processStartedAt: "2026-12-08T03:52:43.000Z", processGroupId: null, ...over,
}) as unknown as Parameters<typeof proveOwnerGone>[0];

describe("owner proof on win32", () => {
  it.runIf(process.platform === "win32")("stamps a known process space", () => {
    expect(currentProcessSpaceHash()).toMatch(/^[0-9a-f]{32}$/);
  });

  it("unknown stamp, PID dead -> gone", async () => {
    expect(await proveOwnerGone(stamp(), probe())).toEqual({ verdict: "gone", reason: "pid_dead" });
  });

  it("unknown stamp, same PID alive with same start -> alive", async () => {
    const p = probe({ pidExists: () => true, readStartedAt: async () => new Date("2026-12-08T03:52:43.300Z") });
    expect((await proveOwnerGone(stamp(), p)).verdict).toBe("alive");
  });

  it("unknown stamp, PID reused by a later process -> gone", async () => {
    const p = probe({ pidExists: () => true, readStartedAt: async () => new Date("2026-12-08T05:00:00Z") });
    expect(await proveOwnerGone(stamp(), p)).toEqual({ verdict: "gone", reason: "pid_reused" });
  });

  it("unknown stamp, PID alive, start unreadable -> unprovable", async () => {
    expect((await proveOwnerGone(stamp(), probe({ pidExists: () => true }))).verdict).toBe("unprovable");
  });

  it("unknown stamp from another host -> unprovable", async () => {
    expect(await proveOwnerGone(stamp({ host: "other" }), probe())).toEqual({ verdict: "unprovable", reason: "different_host" });
  });

  it("unknown stamp that requires a recorded space -> unprovable", async () => {
    expect((await proveOwnerGone(stamp({ requireRecordedProcessSpace: true }), probe())).verdict).toBe("unprovable");
  });

  it("non-win32 keeps upstream behaviour", async () => {
    expect(await proveOwnerGone(stamp(), probe({ platform: "linux" })))
      .toEqual({ verdict: "unprovable", reason: "unknown_process_space" });
  });

  it("probe space unknown -> unprovable", async () => {
    expect(await proveOwnerGone(stamp({ processSpace: SPACE }), probe({ processSpace: "unknown" })))
      .toEqual({ verdict: "unprovable", reason: "unknown_process_space" });
  });

  it("same known space dead -> gone; other space -> unprovable", async () => {
    expect((await proveOwnerGone(stamp({ processSpace: SPACE }), probe())).verdict).toBe("gone");
    expect((await proveOwnerGone(stamp({ processSpace: "b".repeat(32) }), probe())).reason).toBe("different_process_space");
  });
});
