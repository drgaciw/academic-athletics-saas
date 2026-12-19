'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { UserButton } from '@clerk/nextjs';

const NAV_ITEMS = [
  { href: '/dashboard', label: 'Dashboard' },
  { href: '/schedule', label: 'Schedule' },
  { href: '/resources', label: 'Resources' },
  { href: '/chat', label: 'AI Assistant' },
];

const HIDDEN_PREFIXES = ['/sign-in', '/sign-up', '/forbidden'];

export function StudentNav() {
  const pathname = usePathname() || '';
  if (HIDDEN_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
    return null;
  }

  return (
    <header className="sticky top-0 z-30 border-b bg-white">
      <div className="container mx-auto flex h-16 items-center justify-between px-6">
        <div className="flex items-center gap-8">
          <Link href="/dashboard" className="text-lg font-semibold text-gray-900">
            Student Portal
          </Link>
          <nav aria-label="Student navigation" className="flex items-center gap-6">
            {NAV_ITEMS.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={
                    active
                      ? 'text-sm font-semibold text-blue-600'
                      : 'text-sm font-medium text-gray-600 hover:text-gray-900'
                  }
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>
        <div className="flex items-center gap-4">
          <UserButton />
        </div>
      </div>
    </header>
  );
}
