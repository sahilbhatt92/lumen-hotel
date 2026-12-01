import { describe, expect, it } from "vitest";
import { checkIn } from "./actions.js";
import { MemoryStore } from "./store.js";

describe("hotel store", () => {
  it("keeps an unchanged assessment out of memory", () => {
    const store = new MemoryStore();
    const before = store.read().revision;
    const outcome = store.transact((state) => checkIn({ ...state, businessDate: "2026-01-01" }, "LH-1842"));
    expect(outcome).not.toBeInstanceOf(Promise);
    if (outcome instanceof Promise) return;
    expect(outcome.ok).toBe(false);
    expect(store.read().revision).toBe(before);
  });

  it("keeps a check-in in memory for the next read", () => {
    const store = new MemoryStore();
    const outcome = store.transact((state) => checkIn(state, "LH-1842"));
    if (outcome instanceof Promise) return;
    expect(outcome.ok).toBe(true);
    expect(store.read().reservations.find((item) => item.id === "LH-1842")?.status).toBe("in_house");
    expect(store.read().rooms.find((room) => room.number === "214")?.status).toBe("occupied");
  });
});
