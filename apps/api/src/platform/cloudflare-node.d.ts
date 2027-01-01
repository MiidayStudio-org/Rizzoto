/*
 * YEH FILE KYA KARTI HAI: Cloudflare ke Node wale module ka TypeScript type. Koi function nahi hai.
 */

declare module 'cloudflare:node' {
  export function handleAsNodeRequest(port: number, request: Request): Promise<Response>;
}
