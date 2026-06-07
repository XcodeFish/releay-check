export interface CaptchaVerifyInput {
  token: string;
  remoteIp?: string;
}

export interface CaptchaVerifier {
  verify(input: CaptchaVerifyInput): Promise<boolean>;
}

export interface TurnstileVerifierOptions {
  secretKey?: string;
  fetchImpl?: typeof fetch;
  allowLocalBypass?: boolean;
}

export class TurnstileVerifier implements CaptchaVerifier {
  private readonly secretKey?: string;
  private readonly fetchImpl: typeof fetch;
  private readonly allowLocalBypass: boolean;

  constructor(options: TurnstileVerifierOptions = {}) {
    this.secretKey = options.secretKey ?? process.env.TURNSTILE_SECRET_KEY;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.allowLocalBypass = options.allowLocalBypass ?? process.env.NODE_ENV !== "production";
  }

  async verify(input: CaptchaVerifyInput): Promise<boolean> {
    const token = input.token.trim();
    if (!token) {
      return false;
    }

    if (this.allowLocalBypass && token === "local-human") {
      return true;
    }

    if (!this.secretKey) {
      return false;
    }

    const body = new URLSearchParams({
      secret: this.secretKey,
      response: token
    });
    if (input.remoteIp) {
      body.set("remoteip", input.remoteIp);
    }

    const response = await this.fetchImpl("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded"
      },
      body
    });
    if (!response.ok) {
      return false;
    }

    const payload = (await response.json()) as { success?: boolean };
    return payload.success === true;
  }
}

export const defaultCaptchaVerifier = new TurnstileVerifier();
