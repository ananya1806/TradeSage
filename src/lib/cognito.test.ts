import { describe, expect, it } from "vitest";
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose";
import { issuerOf, verifyCognitoToken, type CognitoConfig } from "./cognito";

const base = { region: "us-east-1", userPoolId: "us-east-1_TEST", clientId: "client-1" };

async function setup() {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  const cfg: CognitoConfig = { ...base, keys: createLocalJWKSet({ keys: [jwk] }) };
  const sign = (claims: Record<string, unknown>, opts: { iss?: string; exp?: string | number; key?: CryptoKey } = {}) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer(opts.iss ?? issuerOf(base))
      .setSubject("user-1")
      .setIssuedAt()
      .setExpirationTime(opts.exp ?? "5m")
      .sign(opts.key ?? privateKey);
  return { cfg, sign };
}

describe("verifyCognitoToken", () => {
  it("accepts a valid id token and reads email and groups", async () => {
    const { cfg, sign } = await setup();
    const t = await sign({ token_use: "id", aud: "client-1", email: "a@b.co", "cognito:groups": ["admin"] });
    expect(await verifyCognitoToken(t, cfg)).toEqual({ sub: "user-1", email: "a@b.co", groups: ["admin"], isAdmin: true });
  });

  it("treats a user with no groups as not an admin", async () => {
    const { cfg, sign } = await setup();
    const t = await sign({ token_use: "id", aud: "client-1", email: "a@b.co" });
    expect((await verifyCognitoToken(t, cfg))?.isAdmin).toBe(false);
  });

  it("accepts an access token only when asked for one", async () => {
    const { cfg, sign } = await setup();
    const t = await sign({ token_use: "access", client_id: "client-1" });
    expect(await verifyCognitoToken(t, cfg, "access")).not.toBeNull();
    expect(await verifyCognitoToken(t, cfg, "id")).toBeNull();
  });

  it("rejects the wrong app client", async () => {
    const { cfg, sign } = await setup();
    expect(await verifyCognitoToken(await sign({ token_use: "id", aud: "other" }), cfg)).toBeNull();
  });

  it("rejects the wrong issuer", async () => {
    const { cfg, sign } = await setup();
    const t = await sign({ token_use: "id", aud: "client-1" }, { iss: "https://evil.example.com/pool" });
    expect(await verifyCognitoToken(t, cfg)).toBeNull();
  });

  it("rejects an expired token", async () => {
    const { cfg, sign } = await setup();
    const t = await sign({ token_use: "id", aud: "client-1" }, { exp: Math.floor(Date.now() / 1000) - 60 });
    expect(await verifyCognitoToken(t, cfg)).toBeNull();
  });

  it("rejects a token signed with a different key", async () => {
    const { cfg, sign } = await setup();
    const other = await generateKeyPair("RS256");
    const t = await sign({ token_use: "id", aud: "client-1" }, { key: other.privateKey });
    expect(await verifyCognitoToken(t, cfg)).toBeNull();
  });

  it("rejects garbage", async () => {
    const { cfg } = await setup();
    expect(await verifyCognitoToken("not-a-token", cfg)).toBeNull();
    expect(await verifyCognitoToken("", cfg)).toBeNull();
  });
});
