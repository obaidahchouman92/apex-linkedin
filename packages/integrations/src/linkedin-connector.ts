import { readMember } from "./linkedin-api.ts";
import { type SealedToken, sealToken, type TokenKey, tokenOwner } from "./token-box.ts";

const SCOPES = ["openid", "profile", "w_member_social"];
const TIMEOUT_MS = 15_000;

export type ConnectedAccount = { memberId: string; memberName: string; scopes: string; expiresAt: Date; token: SealedToken };

export interface LinkedInConnector {
  /** The LinkedIn page where the user says yes or no. */
  authorizeUrl(state: string): string;
  /** Turns the one-time code into a connection. The token never leaves this package unencrypted. */
  connect(code: string, userId: string): Promise<ConnectedAccount | null>;
}

/** Only our own short description of a problem. Never an address, a code or LinkedIn's text. */
export type LinkedInLog = (details: { step: string; status?: number; errorCode?: string | null }) => void;

export type ConnectorConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  tokenKey: TokenKey;
  fetcher?: typeof fetch;
  now?: () => Date;
  log?: LinkedInLog;
};

/** LinkedIn's official sign-in: https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow */
export function linkedInConnector(config: ConnectorConfig): LinkedInConnector {
  const { clientId, clientSecret, redirectUri, tokenKey, fetcher = fetch, now = () => new Date(), log = () => {} } = config;

  async function exchange(code: string): Promise<{ token: string; expiresAt: Date; scopes: string } | null> {
    let response: Response;
    let body: Record<string, unknown> | null;
    const requestedAt = now().getTime();
    try {
      response = await fetcher("https://www.linkedin.com/oauth/v2/accessToken", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
        }).toString(),
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    } catch {
      log({ step: "token request failed" });
      return null;
    }
    const { access_token: token, expires_in: seconds, scope } = body ?? {};
    if (!response.ok || typeof token !== "string" || typeof seconds !== "number" || seconds <= 0) {
      log({ step: "token refused", status: response.status });
      return null;
    }
    // LinkedIn separates scopes with commas or spaces.
    const granted = typeof scope === "string" ? scope.split(/[\s,]+/).filter(Boolean) : [];
    if (!granted.includes("w_member_social")) {
      log({ step: "posting permission missing", status: response.status });
      return null;
    }
    return { token, scopes: granted.join(" "), expiresAt: new Date(requestedAt + seconds * 1000) };
  }

  return {
    authorizeUrl(state) {
      const url = new URL("https://www.linkedin.com/oauth/v2/authorization");
      const query = { response_type: "code", client_id: clientId, redirect_uri: redirectUri, state, scope: SCOPES.join(" ") };
      for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
      return url.href;
    },
    async connect(code, userId) {
      const granted = await exchange(code);
      if (!granted) return null;
      const { token, scopes, expiresAt } = granted;
      const { member, status, errorCode } = await readMember(token, fetcher);
      if (!member) {
        log({ step: "member not readable", status, errorCode });
        return null;
      }
      const sealed = sealToken(token, tokenOwner(userId, member.sub), tokenKey);
      return { memberId: member.sub, memberName: member.name || "LinkedIn member", scopes, expiresAt, token: sealed };
    },
  };
}
