/*
 * YEH FILE KYA KARTI HAI: Hotel ke saare pages ka common dhaancha.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - Layout: har hotel page ko HotelLayout ke andar rakhta hai
 */

import { HotelLayout } from '@/components/pms/hotel-context';
export default function Layout({ children }: { children: React.ReactNode }) {
  return <HotelLayout>{children}</HotelLayout>;
}
