import { identityError, type IdentityProvider, type Tokens } from "@/lib/identity";
import type { CognitoIdentity } from "@/lib/cognito";

type FakeUser = { sub: string; email: string; password: string; confirmed: boolean; disabled: boolean; admin: boolean; code: string };

/** In-memory stand-in for the Cognito user pool, with the same rules the app relies on. */
export class FakeIdentity implements IdentityProvider {
  readonly users = new Map<string, FakeUser>();
  private readonly tokens = new Map<string, CognitoIdentity>();

  private find(email: string) {
    return this.users.get(email);
  }

  async signUp(email: string, password: string) {
    if (this.find(email)) throw identityError("EXISTS");
    if (password.length < 10) throw identityError("WEAK_PASSWORD");
    const sub = crypto.randomUUID();
    this.users.set(email, { sub, email, password, confirmed: false, disabled: false, admin: false, code: "123456" });
    return sub;
  }

  async confirmSignUp(email: string, code: string) {
    const u = this.find(email);
    if (!u || u.code !== code) throw identityError("BAD_CODE");
    u.confirmed = true;
  }

  async resendCode(email: string) {
    const u = this.find(email);
    if (u) u.code = "654321";
  }

  async signIn(email: string, password: string): Promise<Tokens> {
    const u = this.find(email);
    if (!u || u.password !== password) throw identityError("BAD_CREDENTIALS");
    if (u.disabled) throw identityError("DISABLED");
    if (!u.confirmed) throw identityError("NOT_CONFIRMED");
    const idToken = `id-${crypto.randomUUID()}`;
    this.tokens.set(idToken, { sub: u.sub, email: u.email, groups: u.admin ? ["admin"] : [], isAdmin: u.admin });
    return { idToken, accessToken: `access-${u.email}` };
  }

  async verifyIdToken(idToken: string) {
    return this.tokens.get(idToken) ?? null;
  }

  async changePassword(accessToken: string, current: string, next: string) {
    const u = this.find(accessToken.replace(/^access-/, ""));
    if (!u || u.password !== current) throw identityError("BAD_CREDENTIALS");
    if (next.length < 10) throw identityError("WEAK_PASSWORD");
    u.password = next;
  }

  private bySub(sub: string) {
    return [...this.users.values()].find((u) => u.sub === sub);
  }

  async setDisabled(userId: string, disabled: boolean) {
    const u = this.bySub(userId);
    if (u) u.disabled = disabled;
  }

  async deleteUser(userId: string) {
    const u = this.bySub(userId);
    if (u) this.users.delete(u.email);
  }

  async createConfirmedUser(email: string, password: string, _name: string, admin: boolean) {
    const sub = this.find(email)?.sub ?? crypto.randomUUID();
    this.users.set(email, { sub, email, password, confirmed: true, disabled: false, admin, code: "" });
    return sub;
  }
}
