import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "./tauriEnv";
import type { TagSetup } from "../tagging/model";

export type LicenseSeat = {
  id: string;
  name: string;
  fingerprint: string;
  thisMac: boolean;
};

export type TeamPreset = {
  id: string;
  name: string;
  setup: TagSetup;
};

export type LicenseTeam = {
  id: string;
  name: string;
  owner: string;
  members: string[];
  invites: { email: string; from: string }[];
  presets: TeamPreset[];
};

export type LicenseStatus = {
  mode: "local" | "live";
  signedIn: boolean;
  email: string | null;
  name: string | null;
  trialEndsMs: number | null;
  trialActive: boolean;
  locked: boolean;
  paid: boolean;
  plan: string | null;
  seats: LicenseSeat[];
  seatLimitReached: boolean;
  team: LicenseTeam | null;
  pendingInvites: { teamId: string; teamName: string; from: string }[];
  missingSecrets: string[];
  monthlyCents: number;
  yearlyCents: number;
};

export type CheckoutResult = {
  mode: string;
  url: string | null;
  paid: boolean;
  message: string;
};

const listeners = new Set<() => void>();
let current: LicenseStatus | null = null;

export function licenseSnapshot(): LicenseStatus | null {
  return current;
}

export function subscribeLicense(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function publish(status: LicenseStatus) {
  current = status;
  listeners.forEach((listener) => listener());
  return status;
}

export function teamSeatPrice(users: number, yearly: boolean): number {
  const unit = yearly ? 129 : 12.99;
  const count = Math.max(1, users);
  const full = Math.min(count, 2);
  const discounted = Math.max(count - 2, 0);
  return full * unit + discounted * unit * 0.9;
}

export async function loadLicense(): Promise<LicenseStatus> {
  if (!isTauri()) {
    return publish({
      mode: "local",
      signedIn: true,
      email: null,
      name: null,
      trialEndsMs: null,
      trialActive: true,
      locked: false,
      paid: false,
      plan: null,
      seats: [],
      seatLimitReached: false,
      team: null,
      pendingInvites: [],
      missingSecrets: [],
      monthlyCents: 1299,
      yearlyCents: 12900,
    });
  }
  return publish(await invoke<LicenseStatus>("license_status"));
}

export async function signupLicense(name: string, email: string, password: string) {
  return publish(await invoke<LicenseStatus>("license_signup", { name, email, password }));
}

export async function loginLicense(email: string, password: string) {
  return publish(await invoke<LicenseStatus>("license_login", { email, password }));
}

export async function logoutLicense() {
  return publish(await invoke<LicenseStatus>("license_logout"));
}

export async function releaseSeat(seatId: string) {
  return publish(await invoke<LicenseStatus>("license_release_seat", { seatId }));
}

export async function checkoutLicense(plan: "monthly" | "yearly") {
  return invoke<CheckoutResult>("license_checkout", { plan });
}

export async function refreshLicense() {
  return publish(await invoke<LicenseStatus>("license_refresh"));
}

export async function createTeam(name: string) {
  return publish(await invoke<LicenseStatus>("team_create", { name }));
}

export async function inviteTeam(email: string) {
  return publish(await invoke<LicenseStatus>("team_invite", { email }));
}

export async function acceptTeam(teamId: string) {
  return publish(await invoke<LicenseStatus>("team_accept", { teamId }));
}

export async function saveTeamPreset(id: string | null, name: string, setup: TagSetup) {
  return publish(await invoke<LicenseStatus>("team_save_preset", { id, name, setup }));
}

export async function deleteTeamPreset(id: string) {
  return publish(await invoke<LicenseStatus>("team_delete_preset", { id }));
}
