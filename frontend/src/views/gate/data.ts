/** The gate's data: the two calls of signing in with a code from the mail, and what an invitation link says. */

import { load } from "@/account";
import { api, ApiError } from "@/server";
import { dayNo, dayShort } from "@/ui/format";

/** As in rpgeo: a code is six digits and lasts ten minutes; a new one can be asked for after a minute */
export const CODE_LEN = 6;
export const LIFE_S = 600;
export const RESEND_S = 60;

/** The roles of the app's title, in its order */
export const ROLES = [
  "Senior Fullstack",
  "Network Engineer",
  "Frontend Developer",
  "DevOps Engineer",
  "Administrator sieci",
  "Data Engineer",
  "Cloud Architect",
  "QA Engineer",
  "Security Analyst",
  "Backend Developer",
  "Mobile Developer",
  "Data Scientist",
  "SAP Consultant",
  "Embedded Developer",
  "Scrum Master",
];

export type Invitation = {
  token: string;
  /** False once the link expired or was used */
  alive: boolean;
  /** The last day the link works, as the sheet shows it */
  until: string;
  /** The address the invitation was made for, when it was made for one */
  email: string;
};

/** What the invitation behind a link's token is. Throws when the server cannot say */
export async function readInvitation(token: string): Promise<Invitation> {
  const got = await api.get<{ valid: boolean; email: string | null; expires_at: string | null }>(`/auth/invite/${encodeURIComponent(token)}`);
  const until = got.expires_at ? dayShort(dayNo(Date.parse(got.expires_at))) : "";
  return { token, alive: got.valid, until, email: got.email ?? "" };
}

/** What kept a call from going through: the address is not one, too many tries for now, or no way to the server */
export type Trouble = "" | "address" | "busy" | "offline";

function troubleOf(e: unknown): Trouble {
  if (!(e instanceof ApiError)) throw e;
  return e.status === 422 ? "address" : e.status === 429 || e.status === 503 ? "busy" : "offline";
}

/**
 * Mails a fresh code to the address, if it is one that may come in (an account, or the invitation given). The server
 * answers the same either way, so the gate never says whether an address has an account.
 */
export async function sendCode(email: string, invite: string): Promise<Trouble> {
  try {
    await api.post("/auth/email/start", { email, invite: invite || null });
    return "";
  } catch (e) {
    return troubleOf(e);
  }
}

/** "in": the code was the one mailed to the address, and the account with all that is its own is loaded. "wrong": it was not */
export async function checkCode(email: string, code: string): Promise<"in" | "wrong" | "busy" | "offline"> {
  try {
    await api.post("/auth/email/verify", { email, code });
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    return e.status === 429 || e.status === 503 ? "busy" : e.status === 0 || e.status >= 500 ? "offline" : "wrong";
  }
  try {
    await load();
    return "in";
  } catch {
    return "offline";
  }
}
