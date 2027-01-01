/*
 * YEH FILE KYA KARTI HAI: Landing page par naram scroll.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - SmoothScroll: andar ke content ko smooth scroll deta hai
 */

'use client';

import { ReactLenis } from 'lenis/react';
import 'lenis/dist/lenis.css';

export function SmoothScroll({ children }: { children: React.ReactNode }) {
  return (
    <ReactLenis root options={{ lerp: 0.12, wheelMultiplier: 0.9 }}>
      {children}
    </ReactLenis>
  );
}
