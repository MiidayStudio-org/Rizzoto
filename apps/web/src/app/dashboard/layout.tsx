/*
 * YEH FILE KYA KARTI HAI: Dashboard ke har page ka dhaancha: login check, sidebar aur QR alerts.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - DashboardLayout: sidebar ke saath page ka content dikhata hai
 */

import { QrAlerts } from '@/components/qr/qr-alerts';
import { SessionGate } from '@/components/shell/session-gate';
import { Sidebar } from '@/components/shell/sidebar';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <SessionGate>
      <QrAlerts />
      <div className="lg:flex">
        <Sidebar />
        <main className="min-w-0 flex-1">
          <div className="mx-auto max-w-[1080px] px-5 py-8 sm:px-8 lg:py-10">{children}</div>
        </main>
      </div>
    </SessionGate>
  );
}
