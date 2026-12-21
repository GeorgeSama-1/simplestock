import crypto from 'node:crypto';
import type { SettingsRepository } from '../repositories/settings.repository.ts';
import { AppError } from './stock.service.ts';

export type AuthMode = 'env' | 'db' | 'unconfigured';

interface TokenPayload {
  jti: string;
  iat: number;
  exp: number;
  ver: number;
}

interface RateLimitBucket {
  failures: number;
  resetAt: number;
}

export const SESSION_COOKIE_NAME = 'simplestock_session';
export const TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const RATE_LIMIT_MAX_FAILURES = 10;

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(input: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const pad = input.length % 4 === 0 ? '' : '='.repeat(4 - (input.length % 4));
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/') + pad;
  return Buffer.from(b64, 'base64');
}

function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPasswordScrypt(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex || expectedHex.length !== 128) return false;
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const actualBuf = crypto.scryptSync(password, salt, 64);
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

function verifyPasswordConstantTime(password: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(password, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

export class AuthService {
  private readonly revokedJtis = new Map<string, number>();
  private readonly loginFailures = new Map<string, RateLimitBucket>();

  constructor(private readonly settingsRepo: SettingsRepository) {}

  private getSigningKey(): Buffer {
    const envSecret = process.env.AUTH_SESSION_SECRET?.trim();
    const rawSecret = envSecret || this.settingsRepo.getOrCreateAuthSigningSecret();
    return crypto.createHash('sha256').update(rawSecret, 'utf8').digest();
  }

  private getTokenVersion(): number {
    return this.settingsRepo.getAuthTokenVersion();
  }

  private getEnvPassword(): string | null {
    const val = process.env.ACCESS_PASSWORD?.trim();
    return val ? val : null;
  }

  public getMode(): AuthMode {
    if (this.getEnvPassword()) return 'env';
    if (this.settingsRepo.getAuthPasswordHash()) return 'db';
    return 'unconfigured';
  }

  public issueToken(): string {
    const now = Math.floor(Date.now() / 1000);
    const payload: TokenPayload = {
      jti: crypto.randomUUID(),
      iat: now,
      exp: now + TOKEN_TTL_SECONDS,
      ver: this.getTokenVersion(),
    };
    const payloadB64 = base64UrlEncode(JSON.stringify(payload));
    const sig = crypto.createHmac('sha256', this.getSigningKey()).update(payloadB64).digest();
    return `${payloadB64}.${base64UrlEncode(sig)}`;
  }

  public verifyToken(token: string | undefined): { valid: boolean; jti?: string; exp?: number } {
    if (!token) return { valid: false };
    const dotIndex = token.indexOf('.');
    if (dotIndex <= 0 || dotIndex !== token.lastIndexOf('.')) {
      return { valid: false };
    }
    const payloadB64 = token.slice(0, dotIndex);
    const sigB64 = token.slice(dotIndex + 1);
    const providedSig = base64UrlDecode(sigB64);
    if (!providedSig) return { valid: false };

    const expectedSig = crypto.createHmac('sha256', this.getSigningKey()).update(payloadB64).digest();
    if (
      providedSig.length !== expectedSig.length ||
      !crypto.timingSafeEqual(providedSig, expectedSig)
    ) {
      return { valid: false };
    }

    const payloadBuf = base64UrlDecode(payloadB64);
    if (!payloadBuf) return { valid: false };

    try {
      const payload = JSON.parse(payloadBuf.toString('utf8')) as Partial<TokenPayload>;
      const now = Math.floor(Date.now() / 1000);
      if (
        typeof payload.jti !== 'string' ||
        typeof payload.exp !== 'number' ||
        typeof payload.ver !== 'number'
      ) {
        return { valid: false };
      }
      if (payload.exp <= now) return { valid: false };
      if (payload.ver !== this.getTokenVersion()) return { valid: false };
      if (this.revokedJtis.has(payload.jti)) return { valid: false };
      return { valid: true, jti: payload.jti, exp: payload.exp };
    } catch {
      return { valid: false };
    }
  }

  public revokeToken(token: string | undefined): void {
    const parsed = this.verifyToken(token);
    if (parsed.valid && parsed.jti && parsed.exp) {
      this.pruneRevoked();
      this.revokedJtis.set(parsed.jti, parsed.exp);
    }
  }

  private pruneRevoked(): void {
    const now = Math.floor(Date.now() / 1000);
    for (const [jti, exp] of this.revokedJtis.entries()) {
      if (exp <= now) {
        this.revokedJtis.delete(jti);
      }
    }
  }

  private checkRateLimit(clientKey: string): void {
    const now = Date.now();
    const bucket = this.loginFailures.get(clientKey);
    if (!bucket) return;
    if (bucket.resetAt <= now) {
      this.loginFailures.delete(clientKey);
      return;
    }
    if (bucket.failures >= RATE_LIMIT_MAX_FAILURES) {
      const remainMin = Math.max(1, Math.ceil((bucket.resetAt - now) / 60_000));
      throw new AppError(
        429,
        'TOO_MANY_ATTEMPTS',
        `密码错误次数过多，请 ${remainMin} 分钟后再试`
      );
    }
  }

  private recordFailure(clientKey: string): void {
    const now = Date.now();
    if (this.loginFailures.size > 500) {
      for (const [k, b] of this.loginFailures.entries()) {
        if (b.resetAt <= now) this.loginFailures.delete(k);
      }
    }
    const bucket = this.loginFailures.get(clientKey);
    if (!bucket || bucket.resetAt <= now) {
      this.loginFailures.set(clientKey, {
        failures: 1,
        resetAt: now + RATE_LIMIT_WINDOW_MS,
      });
    } else {
      bucket.failures += 1;
    }
  }

  private clearFailure(clientKey: string): void {
    this.loginFailures.delete(clientKey);
  }

  public setupInitialPassword(password: string): { token: string; mode: AuthMode } {
    if (this.getEnvPassword()) {
      throw new AppError(
        403,
        'AUTH_ALREADY_CONFIGURED',
        '服务器已通过环境变量配置访问密码，请直接登录'
      );
    }
    const hash = hashPasswordScrypt(password);
    const claimed = this.settingsRepo.claimAuthPasswordHash(hash);
    if (!claimed) {
      throw new AppError(403, 'AUTH_ALREADY_CONFIGURED', '访问密码已设置，请直接登录');
    }
    return { token: this.issueToken(), mode: 'db' };
  }

  public login(password: string, clientKey: string): { token: string; mode: AuthMode } {
    this.checkRateLimit(clientKey);

    const envPassword = this.getEnvPassword();
    if (envPassword) {
      if (!verifyPasswordConstantTime(password, envPassword)) {
        this.recordFailure(clientKey);
        throw new AppError(401, 'INVALID_PASSWORD', '访问密码不正确');
      }
      this.clearFailure(clientKey);
      return { token: this.issueToken(), mode: 'env' };
    }

    const dbHash = this.settingsRepo.getAuthPasswordHash();
    if (!dbHash) {
      throw new AppError(400, 'AUTH_NOT_CONFIGURED', '尚未设置访问密码，请先完成首次初始化');
    }

    if (!verifyPasswordScrypt(password, dbHash)) {
      this.recordFailure(clientKey);
      throw new AppError(401, 'INVALID_PASSWORD', '访问密码不正确');
    }

    this.clearFailure(clientKey);
    return { token: this.issueToken(), mode: 'db' };
  }

  public changePassword(
    currentPassword: string,
    newPassword: string
  ): { token: string; mode: AuthMode } {
    if (this.getEnvPassword()) {
      throw new AppError(
        400,
        'AUTH_ENV_LOCKED',
        '当前密码由服务器环境变量 ACCESS_PASSWORD 控制，请在服务器配置中修改'
      );
    }

    const dbHash = this.settingsRepo.getAuthPasswordHash();
    if (!dbHash || !verifyPasswordScrypt(currentPassword, dbHash)) {
      throw new AppError(401, 'INVALID_PASSWORD', '当前密码不正确');
    }

    const newHash = hashPasswordScrypt(newPassword);
    this.settingsRepo.setAuthPasswordHash(newHash);
    this.settingsRepo.bumpAuthTokenVersion();
    this.revokedJtis.clear();

    return { token: this.issueToken(), mode: 'db' };
  }
}
