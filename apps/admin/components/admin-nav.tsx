'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { UserButton } from '@clerk/nextjs';

const HIDDEN_PATH_PREFIXES = ['/sign-in', '/sign-up', '/forbidden'];

const NAV_LINKS = [
  { href: '/dashboard', label: 'Dashboard' },
  { href: '/students', label: 'Students' },
  { href: '/programs', label: 'Programs' },
] as const;

function normalizeAdminPath(pathname: string | null): string {
  if (!pathname) return '';
  if (pathname === '/admin') return '/';
  if (pathname.startsWith('/admin/')) return pathname.slice('/admin'.length);
  return pathname;
}

export function AdminNav() {
  const pathname = usePathname();
  const normalized = normalizeAdminPath(pathname);

  if (
    HIDDEN_PATH_PREFIXES.some(
      (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`)
    )
  ) {
    return null;
  }

  return (
    <header className="sticky top-0 z-30 border-b bg-white">
      <div className="container mx-auto flex h-16 items-center justify-between px-6">
        <div className="flex items-center gap-8">
          <Link href="/dashboard" className="text-lg font-semibold text-gray-900">
            Admin Portal
          </Link>
          <nav aria-label="Admin navigation" className="flex items-center gap-6">
            {NAV_LINKS.map((item) => {
              const active =
                normalized === item.href || normalized.startsWith(`${item.href}/`);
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
            <a
              href="/admin/evals"
              className="text-sm font-medium text-gray-600 hover:text-gray-900"
            >
              AI Evals
            </a>
          </nav>
        </div>

        <div className="flex items-center gap-4">
          <UserButton />
        </div>
      </div>
    </header>
  );
}
