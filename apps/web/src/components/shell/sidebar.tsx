/*
 * YEH FILE KYA KARTI HAI: Dashboard ki side wali patti aur uske links.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - Sidebar: side patti; phone par khulne wala menu
 * - SidebarContent: links, outlet aur user dikhata hai
 * - allowed: sirf woh links deta hai jinki permission hai
 * - isActive: batata hai ki abhi kaunsa page khula hai
 * - toggleMore: "More" wale links kholta ya band karta hai
 * - logout: session band karke login page par bhejta hai
 * - NavList: links ka ek group
 * - initials: naam ke pehle akshar deta hai, jaise VT
 */

'use client';

import type { Permission } from '@pos/shared';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import {
  Armchair,
  ChartColumn,
  ChevronDown,
  ContactRound,
  History,
  House,
  Hotel,
  LogOut,
  Menu,
  MonitorSmartphone,
  Package,
  ReceiptText,
  Settings,
  Truck,
  UsersRound,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Logo } from '@/components/logo';
import { useHasHotel } from '@/components/pms/use-has-hotel';
import { ThemeToggle } from '@/components/theme-toggle';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useSession } from '@/lib/session';
import { forgetSession } from '@/offline/cache';
import { OutletSwitcher } from './outlet-switcher';

type NavItem = { href: string; label: string; icon: typeof House; permission?: Permission };

const DAILY: NavItem[] = [
  { href: '/dashboard', label: 'Home', icon: House },
  { href: '/dashboard/orders', label: 'Orders', icon: ReceiptText, permission: 'reports.view' },
  { href: '/dashboard/reports', label: 'Reports', icon: ChartColumn, permission: 'reports.view' },
  {
    href: '/dashboard/customers',
    label: 'Customers',
    icon: ContactRound,
    permission: 'order.take',
  },
];

const MANAGE: NavItem[] = [
  { href: '/dashboard/menu', label: 'Menu', icon: UtensilsCrossed },
  { href: '/dashboard/tables', label: 'Tables', icon: Armchair },
  { href: '/dashboard/staff', label: 'Staff', icon: UsersRound, permission: 'staff.manage' },
  { href: '/dashboard/settings', label: 'Settings', icon: Settings, permission: 'outlet.manage' },
];

// needed now and then, so folded away until someone asks for them
const MORE: NavItem[] = [
  {
    href: '/dashboard/inventory',
    label: 'Inventory',
    icon: Package,
    permission: 'inventory.manage',
  },
  { href: '/dashboard/purchases', label: 'Purchases', icon: Truck, permission: 'purchase.manage' },
  { href: '/dashboard/activity', label: 'Activity', icon: History, permission: 'outlet.manage' },
];

const MORE_KEY = 'dashboard.more';

export function Sidebar() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  // close the mobile drawer after navigating
  useEffect(() => setOpen(false), [pathname]);

  return (
    <>
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-paper/90 px-5 py-3 backdrop-blur lg:hidden">
        <Logo href="/dashboard" />
        <button
          onClick={() => setOpen(true)}
          className="rounded-lg p-2 text-ink-soft hover:bg-ink/[0.04]"
          aria-label="Open menu"
        >
          <Menu className="size-5" />
        </button>
      </div>

      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 border-r border-line lg:block">
        <SidebarContent />
      </aside>

      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <m.div
              className="absolute inset-0 bg-black/20"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setOpen(false)}
            />
            <m.aside
              className="absolute inset-y-0 left-0 w-64 bg-paper shadow-xl"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 420, damping: 42 }}
            >
              <button
                onClick={() => setOpen(false)}
                className="absolute top-4 right-3 rounded-lg p-1.5 text-ink-faint hover:text-ink"
                aria-label="Close menu"
              >
                <X className="size-4" />
              </button>
              <SidebarContent />
            </m.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}

function SidebarContent() {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { me, can } = useSession();
  const hasHotel = useHasHotel();
  const hotelAccess = can('hotel.view') || can('hotel.housekeeping') || can('hotel.manage');
  const hotel: NavItem[] = hotelAccess
    ? [
        {
          href: can('hotel.view')
            ? '/dashboard/hotel'
            : can('hotel.manage')
              ? '/dashboard/hotel/settings'
              : '/dashboard/hotel/housekeeping',
          label: 'Hotel',
          icon: Hotel,
        },
      ]
    : [];
  // hotels work from it all day; for a restaurant it is only a thing to set up one day
  const hotelDaily = hasHotel || !can('order.take');
  const allowed = (items: NavItem[]) => items.filter((i) => !i.permission || can(i.permission));
  const daily = [...allowed(DAILY), ...(hotelDaily ? hotel : [])];
  const manage = allowed(MANAGE);
  const more = [...allowed(MORE), ...(hotelDaily ? [] : hotel)];

  const isActive = (href: string) =>
    href === '/dashboard' ? pathname === href : pathname.startsWith(href);
  const [showMore, setShowMore] = useState(() => localStorage.getItem(MORE_KEY) === '1');
  const moreOpen = showMore || more.some((item) => isActive(item.href));

  const nav = useRef<HTMLElement>(null);

  function toggleMore() {
    localStorage.setItem(MORE_KEY, moreOpen ? '0' : '1');
    setShowMore(!moreOpen);
    // on a short screen the opened links would sit below the fold
    if (!moreOpen)
      requestAnimationFrame(() => nav.current?.scrollTo({ top: 9999, behavior: 'smooth' }));
  }

  async function logout() {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    await forgetSession();
    queryClient.clear();
    router.replace('/login');
  }

  return (
    <div className="flex h-full flex-col px-3 py-5">
      <div className="px-2">
        <Logo href="/dashboard" />
      </div>

      <div className="mt-6">
        <OutletSwitcher />
      </div>

      {(can('order.take') || can('kitchen.view')) && (
        <div className="mt-3 flex gap-2">
          {can('order.take') && (
            <Link
              href="/pos"
              className="flex h-10 flex-[1.5] items-center justify-center gap-2 rounded-[10px] bg-ink text-sm font-medium text-on-ink transition-colors hover:bg-ink/85"
            >
              <MonitorSmartphone className="size-4" strokeWidth={1.8} /> Open POS
            </Link>
          )}
          {can('kitchen.view') && (
            <Link
              href="/kitchen"
              className="flex h-10 flex-1 items-center justify-center rounded-[10px] border border-line bg-card px-3 text-sm font-medium transition-colors hover:border-line-strong"
            >
              Kitchen
            </Link>
          )}
        </div>
      )}

      <nav
        ref={nav}
        aria-label="Dashboard navigation"
        className="no-scrollbar mt-5 min-h-0 flex-1 space-y-5 overflow-y-auto"
      >
        <NavList items={daily} isActive={isActive} />
        <NavList title="Manage" items={manage} isActive={isActive} />
        {more.length > 0 && (
          <div>
            <button
              onClick={toggleMore}
              aria-expanded={moreOpen}
              className="flex h-8 w-full items-center justify-between rounded-lg px-2.5 text-xs font-medium text-ink-faint transition-colors hover:text-ink"
            >
              More
              <ChevronDown
                className={cn('size-3.5 transition-transform', moreOpen && 'rotate-180')}
              />
            </button>
            {moreOpen && <NavList items={more} isActive={isActive} />}
          </div>
        )}
      </nav>

      <div className="mt-4 border-t border-line pt-4">
        <div className="flex items-center gap-2.5 px-2">
          <div className="grid size-8 shrink-0 place-items-center rounded-full bg-ink text-xs font-medium text-on-ink">
            {initials(me.user.name)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium">{me.user.name}</p>
            <p className="truncate text-xs text-ink-faint">{me.user.role.name}</p>
          </div>
          <ThemeToggle className="size-8 text-ink-faint" />
          <button
            onClick={logout}
            className="rounded-lg p-1.5 text-ink-faint transition-colors hover:bg-ink/[0.04] hover:text-ink"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

function NavList({
  title,
  items,
  isActive,
}: {
  title?: string;
  items: NavItem[];
  isActive: (href: string) => boolean;
}) {
  if (!items.length) return null;
  return (
    <div className="space-y-0.5">
      {title && (
        <p className="flex h-8 items-center px-2.5 text-xs font-medium text-ink-faint">{title}</p>
      )}
      {items.map(({ href, label, icon: Icon }) => {
        const active = isActive(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors',
              active ? 'font-medium text-ink' : 'text-ink-soft hover:text-ink',
            )}
          >
            {active && (
              <m.span
                layoutId="nav-active"
                className="absolute inset-0 rounded-lg bg-ink/[0.07]"
                transition={{ type: 'spring', stiffness: 500, damping: 40 }}
              />
            )}
            <Icon className="relative size-4" strokeWidth={1.8} />
            <span className="relative">{label}</span>
          </Link>
        );
      })}
    </div>
  );
}

const initials = (name: string) =>
  name
    .split(' ')
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
