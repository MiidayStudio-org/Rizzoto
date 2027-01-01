/*
 * YEH FILE KYA KARTI HAI: Cloudflare par requests ko kai API objects mein baantta hai, taaki ek par
 *   zyada bojh na pade.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class Admission: ek object mein ek saath kitni requests chalengi, uski ginti
 * - run: jagah ho to kaam chalata hai, warna mana kar deta hai
 * - routeToApi: request ko ek API object par bhejta hai; woh full ho to doosre par
 * - copy: request ki copy banata hai, taaki doosre object par dobara bhej sakein
 */

import type { ObjectNamespace } from './worker-context';

export const API_SHARDS = 16;
/**
 * Requests running at once in one API object share its budget of outgoing calls
 * (50 on the Workers Free plan; each request needs two or three). Past this
 * many, an object turns requests away before doing any work.
 */
export const MAX_ACTIVE = 15;
const MAX_ATTEMPTS = 6;
const MAX_REPLAY_BYTES = 1_000_000;
const TURNED_AWAY = 'x-rizzoto-turned-away';

/** Counts running requests and refuses the ones that would exhaust the budget. */
export class Admission {
  private active = 0;

  async run(work: () => Promise<Response>): Promise<Response> {
    if (this.active >= MAX_ACTIVE) {
      return new Response(null, { status: 503, headers: { [TURNED_AWAY]: '1' } });
    }
    this.active++;
    try {
      return await work();
    } finally {
      this.active--;
    }
  }
}

/** API objects hold no state, so a request a full one turned away can go to any other. */
export async function routeToApi(
  request: Request,
  headers: Headers,
  home: number,
  stub: (shard: number) => ReturnType<ObjectNamespace['get']>,
): Promise<Response> {
  const size = Number(request.headers.get('content-length') ?? NaN);
  const replayable = !request.body || size <= MAX_REPLAY_BYTES;
  const body = request.body && replayable ? await request.arrayBuffer() : undefined;
  const copy = () =>
    replayable
      ? new Request(request.url, {
          method: request.method,
          headers,
          body,
          redirect: 'manual',
          signal: request.signal,
        })
      : new Request(request, { headers });

  let shard = home;
  const others = Array.from({ length: API_SHARDS }, (_, i) => i).filter((i) => i !== home);
  for (let attempt = 1; ; attempt++) {
    const response = await stub(shard).fetch(copy());
    if (!response.headers.has(TURNED_AWAY)) return response;
    if (attempt === MAX_ATTEMPTS || !replayable) {
      return Response.json(
        { statusCode: 503, message: 'The server is busy. Please try again in a moment.' },
        { status: 503 },
      );
    }
    [shard] = others.splice(Math.floor(Math.random() * others.length), 1);
  }
}
