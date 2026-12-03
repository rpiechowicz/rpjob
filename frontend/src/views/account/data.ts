import { api } from "@/server";

export type Invite = {
  id: number;
  state: "open" | "used" | "revoked" | "expired";
  note: string;
  email: string;
  madeAt: number;
  until: number;
  usedAt: number;
  usedBy: string;
};

export type Source = {
  key: string;
  name: string;
  url: string;
  /** Its adverts that are live now */
  adverts: number;
  /** How its last fetch went; "never": it has not been fetched yet */
  status: "ok" | "failed" | "running" | "never";
  lastAt: number;
  /** When it last went well, and what that run brought and found gone */
  goodAt: number;
  created: number;
  gone: number;
};

export type AccountPage = {
  email: string;
  since: number;
  /** The browsers signed in to this account, this one among them */
  sessions: number;
  invites: Invite[];
  invitesLeft: number;
  sources: Source[];
  nextFetchAt: number;
};

/** A new invitation: its link is shown this once (the server keeps only its hash) */
export type Made = { id: number; url: string; until: number };

export const loadPage = () => api.get<AccountPage>("/account");
export const makeInvite = (email: string, note: string) => api.post<Made>("/account/invites", { email, note });
export const revokeInvite = (id: number) => api.del(`/account/invites/${id}`);
export const endOthers = () => api.post("/account/sessions/end-others");
export const deleteCv = () => api.del("/account/cv");
export const deleteAccount = () => api.del("/account");
