import { describe, expect, it } from "vitest";
import { commandAllowed, denialMessage } from "./staff.js";
import { hashPassword, verifyPassword } from "./password.js";
import { signToken, verifyToken } from "./token.js";

const mira = { id: "staff-mira", username: "mira", name: "Mira Ellison", role: "front_desk" as const };
const helen = { id: "staff-helen", username: "helen", name: "Helen Ward", role: "manager" as const };

describe("staff access", () => {
  it("lets the front desk check in and assign, and reserves waivers for a manager", () => {
    expect(commandAllowed("front_desk", "check_in")).toBe(true);
    expect(commandAllowed("front_desk", "assign_room")).toBe(true);
    expect(commandAllowed("front_desk", "waive_fee")).toBe(false);
    expect(commandAllowed("front_desk", "override_check_in")).toBe(false);
    expect(commandAllowed("manager", "waive_fee")).toBe(true);
    expect(commandAllowed("manager", "override_check_in")).toBe(true);
    expect(denialMessage("waive_fee")).toMatch(/manager/i);
  });
});

describe("passwords and tokens", () => {
  it("verifies a scrypt hash and rejects a different password", async () => {
    const stored = await hashPassword("seacliff-desk");
    expect(await verifyPassword("seacliff-desk", stored)).toBe(true);
    expect(await verifyPassword("seacliff-manager", stored)).toBe(false);
  });

  it("round-trips a staff token and rejects a tampered one", () => {
    const token = signToken(mira, "test-secret");
    expect(verifyToken(token, "test-secret")).toEqual(mira);
    expect(verifyToken(token, "other-secret")).toBeNull();
    expect(verifyToken(`${token}x`, "test-secret")).toBeNull();
    const manager = signToken(helen, "test-secret", -10);
    expect(verifyToken(manager, "test-secret")).toBeNull();
  });
});
