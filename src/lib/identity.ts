import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminDeleteUserCommand,
  AdminDisableUserCommand,
  AdminEnableUserCommand,
  AdminGetUserCommand,
  AdminSetUserPasswordCommand,
  ChangePasswordCommand,
  CognitoIdentityProviderClient,
  ConfirmSignUpCommand,
  InitiateAuthCommand,
  ResendConfirmationCodeCommand,
  SignUpCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { verifyCognitoToken, type CognitoIdentity } from "./cognito";

/**
 * Sign-in is handled by Amazon Cognito: it stores passwords, sends the email verification code,
 * enforces the password rule and holds the `admin` group. The app talks to it through this
 * interface, so tests can swap in an in-memory fake.
 */
export type IdentityErrorCode = "EXISTS" | "BAD_CREDENTIALS" | "NOT_CONFIRMED" | "BAD_CODE" | "EXPIRED_CODE" | "WEAK_PASSWORD" | "TOO_MANY" | "DISABLED";

export class IdentityError extends Error {
  readonly code: IdentityErrorCode;
  constructor(code: IdentityErrorCode, message: string) {
    super(message);
    this.name = "IdentityError";
    this.code = code;
  }
}

export type Tokens = { idToken: string; accessToken: string };

export interface IdentityProvider {
  /** Registers an unconfirmed user and emails a verification code. Returns the user's id (Cognito `sub`). */
  signUp(email: string, password: string, name: string): Promise<string>;
  confirmSignUp(email: string, code: string): Promise<void>;
  resendCode(email: string): Promise<void>;
  signIn(email: string, password: string): Promise<Tokens>;
  /** Checks a Cognito ID token's signature, issuer, audience and expiry. */
  verifyIdToken(idToken: string): Promise<CognitoIdentity | null>;
  changePassword(accessToken: string, current: string, next: string): Promise<void>;
  setDisabled(userId: string, disabled: boolean): Promise<void>;
  deleteUser(userId: string): Promise<void>;
  /** Creates a confirmed user with a permanent password (admin bootstrap). Returns the user id. */
  createConfirmedUser(email: string, password: string, name: string, admin: boolean): Promise<string>;
}

const MESSAGES: Record<IdentityErrorCode, string> = {
  EXISTS: "An account with this email already exists. If you have not verified it yet, use the code we emailed you.",
  BAD_CREDENTIALS: "Incorrect email or password.",
  NOT_CONFIRMED: "Please verify your email address first.",
  BAD_CODE: "That code is not correct.",
  EXPIRED_CODE: "That code has expired. Send a new one.",
  WEAK_PASSWORD: "Use at least 10 characters.",
  TOO_MANY: "Too many attempts. Please wait a few minutes and try again.",
  DISABLED: "This account is disabled.",
};

export const identityError = (code: IdentityErrorCode) => new IdentityError(code, MESSAGES[code]);

/** Maps Cognito's exception names to the app's error codes; anything else is rethrown. */
function mapCognitoError(e: unknown): never {
  const name = (e as Error)?.name;
  const message = (e as Error)?.message ?? "";
  if (name === "UsernameExistsException" || name === "AliasExistsException") throw identityError("EXISTS");
  if (name === "NotAuthorizedException") throw identityError(/disabled/i.test(message) ? "DISABLED" : "BAD_CREDENTIALS");
  if (name === "UserNotFoundException") throw identityError("BAD_CREDENTIALS");
  if (name === "UserNotConfirmedException") throw identityError("NOT_CONFIRMED");
  if (name === "CodeMismatchException") throw identityError("BAD_CODE");
  if (name === "ExpiredCodeException") throw identityError("EXPIRED_CODE");
  if (name === "InvalidPasswordException") throw identityError("WEAK_PASSWORD");
  if (name === "LimitExceededException" || name === "TooManyRequestsException" || name === "TooManyFailedAttemptsException") throw identityError("TOO_MANY");
  throw e;
}

export class CognitoIdentityProvider implements IdentityProvider {
  private readonly client: CognitoIdentityProviderClient;
  constructor(
    private readonly userPoolId: string,
    private readonly clientId: string,
    private readonly region = process.env.AWS_REGION ?? "us-east-1",
  ) {
    this.client = new CognitoIdentityProviderClient({ region });
  }

  private async call<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      mapCognitoError(e);
    }
  }

  signUp(email: string, password: string, name: string) {
    return this.call(async () => {
      const r = await this.client.send(
        new SignUpCommand({ ClientId: this.clientId, Username: email, Password: password, UserAttributes: [{ Name: "email", Value: email }, { Name: "name", Value: name }] }),
      );
      return r.UserSub as string;
    });
  }

  confirmSignUp(email: string, code: string) {
    return this.call(async () => {
      await this.client.send(new ConfirmSignUpCommand({ ClientId: this.clientId, Username: email, ConfirmationCode: code }));
    });
  }

  resendCode(email: string) {
    return this.call(async () => {
      await this.client.send(new ResendConfirmationCodeCommand({ ClientId: this.clientId, Username: email }));
    });
  }

  signIn(email: string, password: string) {
    return this.call(async () => {
      const r = await this.client.send(
        new InitiateAuthCommand({ ClientId: this.clientId, AuthFlow: "USER_PASSWORD_AUTH", AuthParameters: { USERNAME: email, PASSWORD: password } }),
      );
      const a = r.AuthenticationResult;
      if (!a?.IdToken || !a.AccessToken) throw identityError("BAD_CREDENTIALS");
      return { idToken: a.IdToken, accessToken: a.AccessToken };
    });
  }

  verifyIdToken(idToken: string) {
    return verifyCognitoToken(idToken, { region: this.region, userPoolId: this.userPoolId, clientId: this.clientId }, "id");
  }

  changePassword(accessToken: string, current: string, next: string) {
    return this.call(async () => {
      await this.client.send(new ChangePasswordCommand({ AccessToken: accessToken, PreviousPassword: current, ProposedPassword: next }));
    });
  }

  setDisabled(userId: string, disabled: boolean) {
    return this.call(async () => {
      const Cmd = disabled ? AdminDisableUserCommand : AdminEnableUserCommand;
      await this.client.send(new Cmd({ UserPoolId: this.userPoolId, Username: userId }));
    });
  }

  async deleteUser(userId: string) {
    try {
      await this.client.send(new AdminDeleteUserCommand({ UserPoolId: this.userPoolId, Username: userId }));
    } catch (e) {
      if ((e as Error).name !== "UserNotFoundException") throw e;
    }
  }

  async createConfirmedUser(email: string, password: string, name: string, admin: boolean) {
    let id: string | undefined;
    try {
      const r = await this.client.send(
        new AdminCreateUserCommand({
          UserPoolId: this.userPoolId,
          Username: email,
          MessageAction: "SUPPRESS",
          UserAttributes: [{ Name: "email", Value: email }, { Name: "email_verified", Value: "true" }, { Name: "name", Value: name }],
        }),
      );
      id = r.User?.Attributes?.find((a) => a.Name === "sub")?.Value;
    } catch (e) {
      if ((e as Error).name !== "UsernameExistsException") throw e;
    }
    if (!id) {
      const u = await this.client.send(new AdminGetUserCommand({ UserPoolId: this.userPoolId, Username: email }));
      id = u.UserAttributes?.find((a) => a.Name === "sub")?.Value;
    }
    if (!id) throw new Error("Could not read the new user's id");
    await this.client.send(new AdminSetUserPasswordCommand({ UserPoolId: this.userPoolId, Username: email, Password: password, Permanent: true }));
    if (admin) await this.client.send(new AdminAddUserToGroupCommand({ UserPoolId: this.userPoolId, Username: email, GroupName: "admin" }));
    return id;
  }
}

let provider: IdentityProvider | undefined;

/** The Cognito user pool named by COGNITO_USER_POOL_ID and COGNITO_CLIENT_ID. */
export function getIdentity(): IdentityProvider {
  if (!provider) {
    const pool = process.env.COGNITO_USER_POOL_ID;
    const client = process.env.COGNITO_CLIENT_ID;
    if (!pool || !client) throw new Error("COGNITO_USER_POOL_ID and COGNITO_CLIENT_ID must be set");
    provider = new CognitoIdentityProvider(pool, client);
  }
  return provider;
}
