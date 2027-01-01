const SCRIPT = 'https://checkout.razorpay.com/v1/checkout.js';

export type Checkout = {
  keyId: string;
  orderId: string;
  amount: number;
  currency: string;
  name: string;
};

type Options = {
  key: string;
  order_id: string;
  amount: number;
  currency: string;
  name: string;
  theme: { color: string };
  handler: () => void;
  modal: { ondismiss: () => void; confirm_close: boolean };
};
type Razorpay = new (options: Options) => { open: () => void };

/** Loaded only when a guest wants to pay. */
function load() {
  return new Promise<Razorpay>((resolve, reject) => {
    const ready = () => (window as unknown as { Razorpay?: Razorpay }).Razorpay;
    const loaded = ready();
    if (loaded) return resolve(loaded);
    const script = document.createElement('script');
    script.src = SCRIPT;
    const fail = () => {
      script.remove(); // so the next tap tries again
      reject(new Error('The payment page did not open. Please try again or pay at the counter.'));
    };
    script.onload = () => {
      const made = ready();
      if (made) resolve(made);
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  });
}

/**
 * Razorpay's own window, which asks for the UPI app or card. True when it says
 * the guest paid, false when it was closed; the server finds out for itself.
 */
export async function openCheckout(c: Checkout) {
  const Razorpay = await load();
  return new Promise<boolean>((resolve) => {
    new Razorpay({
      key: c.keyId,
      order_id: c.orderId,
      amount: c.amount,
      currency: c.currency,
      name: c.name,
      theme: { color: '#1b1b19' },
      handler: () => resolve(true),
      modal: { ondismiss: () => resolve(false), confirm_close: true },
    }).open();
  });
}
