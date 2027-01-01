/*
 * YEH FILE KYA KARTI HAI: Dashboard ka page badalne par halka animation.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - Template: naye page ko dheere se dikhata hai
 */

'use client';

import * as m from 'motion/react-m';

// template (not layout) remounts on every navigation, so each page fades in
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <m.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </m.div>
  );
}
