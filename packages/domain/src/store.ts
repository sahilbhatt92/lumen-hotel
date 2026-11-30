import type { ActionOutcome, HotelState } from "./types.js";
import { createSeedState } from "./seed.js";

export interface Actor {
  id: string;
  name: string;
  role: string;
  command?: string;
}

export interface HotelStore {
  read(): HotelState | Promise<HotelState>;
  transact(
    fn: (state: HotelState) => ActionOutcome,
    actor?: Actor,
  ): ActionOutcome | Promise<ActionOutcome>;
}

export class MemoryStore implements HotelStore {
  constructor(private state: HotelState = createSeedState()) {}

  read(): HotelState {
    return structuredClone(this.state);
  }

  transact(fn: (state: HotelState) => ActionOutcome): ActionOutcome {
    const outcome = fn(structuredClone(this.state));
    if (outcome.ok && outcome.changed) this.state = outcome.state;
    return outcome;
  }
}
