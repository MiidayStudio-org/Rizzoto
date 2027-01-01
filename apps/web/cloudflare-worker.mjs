/*
 * YEH FILE KYA KARTI HAI: Cloudflare par web app yahan se shuru hoti hai.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - fetch: photo cache se, /api wali request API ko, aur baaki page web app ko deta hai
 */

// Cloudflare entry for the web app. Pages go to the OpenNext handler; /api goes
// straight to the API Worker over the API service binding.
//
// A plain fetch (the next.config rewrite) would reach the API with the web
// Worker's own address in cf-connecting-ip, so every visitor would share one
// rate-limit bucket (5 login codes a minute for the whole site). Over a service
// binding the edge-set cf-connecting-ip of the real visitor is passed along, and
// the request skips Next entirely, which keeps the web Worker's CPU time low.
import handler from './.open-next/worker.js';

export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from './.open-next/worker.js';

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    // a photo's address never changes what it shows, so the edge can keep it
    if (env.API && request.method === 'GET' && pathname.startsWith('/api/photos/')) {
      const key = new Request(new URL(pathname, request.url));
      const kept = await caches.default.match(key);
      if (kept) return kept;
      const photo = await env.API.fetch(request);
      if (photo.ok) ctx.waitUntil(caches.default.put(key, photo.clone()));
      return photo;
    }
    if (env.API && (pathname === '/api' || pathname.startsWith('/api/'))) {
      return env.API.fetch(request);
    }
    return handler.fetch(request, env, ctx);
  },
};
