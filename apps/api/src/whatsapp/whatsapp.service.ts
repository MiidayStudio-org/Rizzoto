/*
 * YEH FILE KYA KARTI HAI: WhatsApp gateway ko message bhejne ko kehta hai. WHATSAPP_URL ya
 *   WHATSAPP_API_KEY na ho to band rehta hai, baaki API chalti rehti hai.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class WhatsappService: WhatsApp ki service
 * - ready: batata hai ki gateway ki settings bhari hain ya nahi
 * - reserve: bhejne ki jagah leta hai; ek saath zyada message ho to mana karta hai
 * - send: message bhejta hai aur batata hai ki gaya, nahi gaya, ya pakka nahi pata
 * - call: gateway ko ek hi baar request bhejta hai, dobara koshish nahi karta
 * - refusal: gateway ke error ko staff ke samajhne layak message banata hai
 */

import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export type WhatsappMessage = { phone: string; message: string; link: string };

/** UNKNOWN: no clear answer, so the message may or may not have gone. */
export type WhatsappResult =
  { status: 'SENT' } | { status: 'FAILED'; error: string } | { status: 'UNKNOWN' };

const TIMEOUT = 60_000;
/** The gateway sends one at a time, so a longer line would only time out. */
const MAX_ACTIVE = 3;
// Cloudflare's own answers when it never reached the gateway
const UNREACHED = new Set([521, 523, 530]);

const NOT_WORKING = 'WhatsApp sending is not working right now. Use “Open WhatsApp” instead.';

@Injectable()
export class WhatsappService {
  private readonly logger = new Logger(WhatsappService.name);
  private readonly url: string;
  private readonly key: string;
  private active = 0;

  constructor(config: ConfigService) {
    this.url = config.get<string>('WHATSAPP_URL') ?? '';
    this.key = config.get<string>('WHATSAPP_API_KEY') ?? '';
  }

  get ready() {
    return Boolean(this.url && this.key);
  }

  /** Takes a place in the line, or returns null when it is full. Call the result to give it back. */
  reserve(): (() => void) | null {
    if (this.active >= MAX_ACTIVE) return null;
    this.active++;
    return () => void this.active--;
  }

  async send(body: WhatsappMessage): Promise<WhatsappResult> {
    const result = await this.call(body);
    // neither the key, the number nor the gateway's own words belong in the log
    if (result.status !== 'SENT') this.logger.warn(`WhatsApp message: ${result.status}`);
    return result;
  }

  private async call(body: WhatsappMessage): Promise<WhatsappResult> {
    let status: number;
    let data: { ok?: boolean; sent?: unknown } | null;
    try {
      const response = await fetch(new URL('/api/v1/send', this.url), {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': this.key },
        body: JSON.stringify(body),
        // never carry the key to another address
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT),
      });
      status = response.status;
      data = await response.json().catch(() => null);
    } catch (error) {
      const code = (error as { cause?: { code?: string } }).cause?.code;
      if (code === 'ECONNREFUSED' || code === 'ENOTFOUND')
        return { status: 'FAILED', error: NOT_WORKING };
      return { status: 'UNKNOWN' };
    }
    if (status === 200 && data?.ok && Array.isArray(data.sent) && data.sent.includes('link'))
      return { status: 'SENT' };
    const error = refusal(status, data?.ok === false);
    if (!error) return { status: 'UNKNOWN' };
    this.logger.warn(`WhatsApp gateway answered ${status}`);
    return { status: 'FAILED', error };
  }
}

/** What to tell staff, or null when the answer does not prove the message stayed unsent. */
function refusal(status: number, fromGateway: boolean) {
  if (status === 400) return 'Check the number. It may not be on WhatsApp.';
  if (status === 429) return 'Too many WhatsApp messages just now. Try again in a few minutes.';
  if (status === 401 || status === 403 || UNREACHED.has(status)) return NOT_WORKING;
  // a proxy in front can also say 502 or 503, perhaps after the message went
  if ((status === 502 || status === 503) && fromGateway) return NOT_WORKING;
  if (status >= 300 && status < 500) return NOT_WORKING;
  return null;
}
