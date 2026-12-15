import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/db";
import { createTestDb, fixedFx } from "@/test/db";
import { FakeIdentity } from "@/test/fakeIdentity";
import { AccountError, changePassword, confirmEmail, deleteUser, getUser, registerUser, setDisabled, signIn } from "./users";
import { getAccount, getLedger } from "./wallet";

let db: Db;
let idp: FakeIdentity;
beforeEach(async () => {
  db = await createTestDb();
  idp = new FakeIdentity();
});

const PW = "correct-horse-battery";
const register = (email = "ana@example.com", currency = "USD") => registerUser(db, { email, name: "Ana Test", password: PW, currency }, idp);
const login = (email = "ana@example.com", password = PW) => signIn(db, email, password, idp, fixedFx);

describe("sign-up and sign-in with Cognito", () => {
  it("needs a verified email before the account opens", async () => {
    const id = await register();
    expect((await getUser(db, id))?.cashCents).toBeUndefined();
    expect(await login()).toEqual({ ok: false, reason: "NOT_CONFIRMED" });
    await expect(confirmEmail("ana@example.com", "000000", idp)).rejects.toBeInstanceOf(AccountError);
    await confirmEmail("ana@example.com", "123456", idp);
    expect(await login()).toEqual({ ok: true, userId: id });
  });

  it("grants the welcome credits once, in the currency chosen at sign-up", async () => {
    const id = await register("inr@example.com", "INR");
    await confirmEmail("inr@example.com", "123456", idp);
    await login("inr@example.com");
    await login("inr@example.com");
    expect(await getAccount(db, id)).toEqual({ cashCents: 10_000_000 * 80, currency: "INR" });
    expect((await getLedger(db, id)).filter((l) => l.kind === "signup_grant")).toHaveLength(1);
  });

  it("refuses wrong passwords and duplicate emails", async () => {
    await register();
    await confirmEmail("ana@example.com", "123456", idp);
    expect(await login("ana@example.com", "wrong-password-1")).toEqual({ ok: false, reason: "BAD_CREDENTIALS" });
    await expect(register()).rejects.toThrow(/already exists/);
  });

  it("copies the Cognito admin group into the app role at sign-in", async () => {
    const id = await idp.createConfirmedUser("boss@example.com", PW, "Boss", true);
    expect(await login("boss@example.com")).toEqual({ ok: true, userId: id });
    expect((await getUser(db, id))?.role).toBe("admin");
  });

  it("keeps disabled users out until re-enabled", async () => {
    const id = await register();
    await confirmEmail("ana@example.com", "123456", idp);
    await login();
    await setDisabled(db, id, id, true, idp);
    expect((await login()).ok).toBe(false);
    await setDisabled(db, id, id, false, idp);
    expect((await login()).ok).toBe(true);
  });

  it("changes the password only with the current one", async () => {
    await register();
    await confirmEmail("ana@example.com", "123456", idp);
    await expect(changePassword("ana@example.com", "not-the-password", "brand-new-password", idp)).rejects.toThrow(/current password/);
    await changePassword("ana@example.com", PW, "brand-new-password", idp);
    expect((await login("ana@example.com", "brand-new-password")).ok).toBe(true);
  });

  it("deletes the Cognito login together with the account", async () => {
    const id = await register();
    await deleteUser(db, id, id, idp);
    expect(await getUser(db, id)).toBeNull();
    expect(idp.users.size).toBe(0);
  });
});
