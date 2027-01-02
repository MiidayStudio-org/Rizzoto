/*
 * YEH FILE KYA KARTI HAI: Server shuru hote hi environment values ki jaanch.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - validateEnv: zaroori value missing ya galat ho to server ko start hone se rokta hai
 * - gatewayUrl: WhatsApp gateway ka address sahi hai ya nahi; http sirf isi computer par chalta hai
 */

// Fail at boot instead of on the first request that needs a missing value.
export function validateEnv(env: Record<string, unknown>) {
  const errors: string[] = [];
  const prod = env.NODE_ENV === 'production';

  if (!env.DATABASE_URL) errors.push('DATABASE_URL is required');

  const secret = String(env.OTP_SECRET ?? '');
  if (!secret) errors.push('OTP_SECRET is required');
  else if (prod && (secret.length < 32 || secret === 'change-me')) {
    errors.push('OTP_SECRET should be a random string of 32+ characters in production');
  }

  if (prod && env.DEV_LOGIN_CODE) errors.push('DEV_LOGIN_CODE must not be set in production');
  if (env.DEV_LOGIN_CODE && !/^\d{6}$/.test(String(env.DEV_LOGIN_CODE))) {
    errors.push('DEV_LOGIN_CODE should be 6 digits');
  }

  if (prod && !env.WEB_URL) errors.push('WEB_URL is required in production');
  if (prod && !env.RESEND_API_KEY) errors.push('RESEND_API_KEY is required in production');

  // WhatsApp is an extra: a mistake here turns it off instead of stopping the billing
  if (env.WHATSAPP_URL && !gatewayUrl(String(env.WHATSAPP_URL))) {
    console.warn('WHATSAPP_URL should be an https address. Sending bills on WhatsApp is off.');
    env.WHATSAPP_URL = '';
  }

  if (errors.length) {
    throw new Error(`Invalid environment:\n  - ${errors.join('\n  - ')}`);
  }
  return env;
}

function gatewayUrl(value: string) {
  if (!URL.canParse(value)) return false;
  const { protocol, hostname } = new URL(value);
  // the key travels with every request
  return protocol === 'https:' || ['localhost', '127.0.0.1'].includes(hostname);
}
