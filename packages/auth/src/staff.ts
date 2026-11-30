export type Role = "front_desk" | "manager";

export interface StaffProfile {
  id: string;
  username: string;
  name: string;
  role: Role;
}

export interface SeededStaff extends StaffProfile {
  password: string;
}

export const SESSION_KEY = "lumen.session";

export const SEEDED_STAFF: readonly SeededStaff[] = [
  {
    id: "staff-mira",
    username: "mira",
    name: "Mira Ellison",
    role: "front_desk",
    password: "seacliff-desk",
  },
  {
    id: "staff-helen",
    username: "helen",
    name: "Helen Ward",
    role: "manager",
    password: "seacliff-manager",
  },
];

const MANAGER_ONLY = new Set(["waive_fee", "override_check_in"]);

export function roleLabel(role: Role): string {
  return role === "manager" ? "Manager" : "Front desk";
}

export function commandAllowed(role: Role, command: string): boolean {
  if (role !== "front_desk" && role !== "manager") return false;
  if (MANAGER_ONLY.has(command)) return role === "manager";
  return true;
}

export function denialMessage(command: string): string {
  if (command === "waive_fee") return "Waiving a fee is reserved for a manager.";
  if (command === "override_check_in") return "A policy override is reserved for a manager.";
  return "That action is not on this watch.";
}
