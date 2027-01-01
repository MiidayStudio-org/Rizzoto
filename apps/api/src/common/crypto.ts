/*
 * YEH FILE KYA KARTI HAI: Random token, hash aur surakshit milaan ke helpers.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - randomToken: lamba random token banata hai
 * - sha256: text ka SHA-256 hash banata hai
 * - hmac: secret key ke saath hash banata hai
 * - randomDigits: random ankon wala code banata hai
 * - safeEqual: do values ko is tarah milata hai ki time se kuch leak na ho
 */

import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'crypto';

export const randomToken = () => randomBytes(32).toString('base64url');

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export const hmac = (value: string, secret: string) =>
  createHmac('sha256', secret).update(value).digest('hex');

export const randomDigits = (length: number) =>
  Array.from({ length }, () => randomInt(0, 10)).join('');

export function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
