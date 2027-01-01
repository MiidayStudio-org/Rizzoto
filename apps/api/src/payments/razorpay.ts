import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';

export type RazorpayKeys = {
  keyId: string;
  secret: string;
  /** ms to wait for an answer */
  patience?: number;
};
export type RazorpayPayment = {
  id: string;
  amount: number; // paise
  currency: string;
  status: 'created' | 'authorized' | 'captured' | 'refunded' | 'failed';
  method: string;
};

/** Minutes. An approval that arrives later than this is given back by Razorpay, not taken. */
const CAPTURE_WITHIN = 12;
const REFUND_AFTER = 24 * 60;

async function call<T>(keys: RazorpayKeys, path: string, body?: object): Promise<T> {
  // only tests set the address; config.ts refuses it in production
  const base = process.env.RAZORPAY_API_URL || 'https://api.razorpay.com';
  let response: Response;
  let data: { error?: { description?: string } } | null;
  try {
    response = await fetch(`${base}/v1/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        authorization: `Basic ${Buffer.from(`${keys.keyId}:${keys.secret}`).toString('base64')}`,
        ...(body && { 'content-type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(keys.patience ?? 10_000),
    });
    data = (await response.json()) as typeof data;
  } catch {
    throw new ServiceUnavailableException('Razorpay did not answer. Please try again.');
  }
  if (response.ok) return data as T;
  if (response.status === 401)
    throw new BadRequestException('Razorpay did not accept this Key ID and Key Secret');
  if (response.status >= 500 || response.status === 429)
    throw new ServiceUnavailableException('Razorpay is busy. Please try again.');
  throw new BadRequestException(`Razorpay: ${data?.error?.description ?? 'request refused'}`);
}

export const razorpay = {
  /** Any signed-in call shows whether the keys work. */
  check: (keys: RazorpayKeys) => call(keys, 'orders?count=1'),

  /** One order can be paid only once, however many phones have it open. */
  createOrder: (keys: RazorpayKeys, paise: number, receipt: string, bill: string) =>
    call<{ id: string }>(keys, 'orders', {
      amount: paise,
      currency: 'INR',
      receipt,
      notes: { bill },
      payment: {
        capture: 'automatic',
        capture_options: {
          automatic_expiry_period: CAPTURE_WITHIN,
          manual_expiry_period: REFUND_AFTER,
          refund_speed: 'normal',
        },
      },
    }),

  payments: async (keys: RazorpayKeys, orderId: string) =>
    (await call<{ items: RazorpayPayment[] }>(keys, `orders/${orderId}/payments`)).items,

  capture: (keys: RazorpayKeys, payment: RazorpayPayment) =>
    call<RazorpayPayment>(keys, `payments/${payment.id}/capture`, {
      amount: payment.amount,
      currency: payment.currency,
    }),
};
