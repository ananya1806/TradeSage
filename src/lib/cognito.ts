import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

/**
 * Verifies Cognito-issued tokens (not yet used by the app; wired in during the Cognito step).
 * Checks signature, issuer, expiry, token type and that the token belongs to our app client.
 */
export type CognitoConfig = {
  region: string;
  userPoolId: string;
  clientId: string;
  /** Override the key source (tests); defaults to the pool's public JWKS. */
  keys?: JWTVerifyGetKey;
};

export type CognitoIdentity = {
  sub: string;
  email: string | null;
  groups: string[];
  isAdmin: boolean;
};

const jwksCache = new Map<string, JWTVerifyGetKey>();

function keysFor(cfg: CognitoConfig): JWTVerifyGetKey {
  if (cfg.keys) return cfg.keys;
  const issuer = issuerOf(cfg);
  let k = jwksCache.get(issuer);
  if (!k) {
    k = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
    jwksCache.set(issuer, k);
  }
  return k;
}

export const issuerOf = (cfg: Pick<CognitoConfig, "region" | "userPoolId">) =>
  `https://cognito-idp.${cfg.region}.amazonaws.com/${cfg.userPoolId}`;

/** Returns the caller's identity, or null for any invalid token. Never throws on bad input. */
export async function verifyCognitoToken(
  token: string,
  cfg: CognitoConfig,
  use: "id" | "access" = "id",
): Promise<CognitoIdentity | null> {
  try {
    const { payload } = await jwtVerify(token, keysFor(cfg), {
      issuer: issuerOf(cfg),
      algorithms: ["RS256"],
    });
    if (payload.token_use !== use) return null;
    const client = use === "id" ? payload.aud : payload.client_id;
    if (client !== cfg.clientId) return null;
    if (typeof payload.sub !== "string") return null;
    const groups = Array.isArray(payload["cognito:groups"])
      ? (payload["cognito:groups"] as unknown[]).filter((g): g is string => typeof g === "string")
      : [];
    return {
      sub: payload.sub,
      email: typeof payload.email === "string" ? payload.email : null,
      groups,
      isAdmin: groups.includes("admin"),
    };
  } catch {
    return null;
  }
}
