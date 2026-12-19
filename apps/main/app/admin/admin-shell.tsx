'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { NavigationBar, useUIStore } from '@aah/ui';
import { useUser } from '@clerk/nextjs';
import {
  LayoutDashboard,
  Users,
  UserCog,
  FlaskConical,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

interface NavEntry {
  label: string;
  href: string;
  icon: typeof LayoutDashboard;
  crossZone?: boolean;
}

const navItems: NavEntry[] = [
  { label: 'Overview', href: '/admin', icon: LayoutDashboard },
  { label: 'Zone Dashboard', href: '/admin/dashboard', icon: LayoutDashboard, crossZone: true },
  { label: 'Students', href: '/admin/students', icon: Users, crossZone: true },
  { label: 'Coaches', href: '/admin/coaches', icon: UserCog },
  { label: 'AI Evaluations', href: '/admin/evals', icon: FlaskConical },
];

export function AdminShell({ children }: { children: React.ReactNode }) {
  const { user } = useUser();
  const pathname = usePathname();
  const { sidebarCollapsed, setSidebarCollapsed } = useUIStore();

  return (
    <div className="flex min-h-[calc(100vh-4rem)]">
      <aside
        className={`flex flex-col border-r bg-background transition-all ${
          sidebarCollapsed ? 'w-16' : 'w-64'
        }`}
      >
        <div className="flex items-center justify-end p-2 border-b">
          <button
            type="button"
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            className="rounded p-1 hover:bg-muted"
          >
            {sidebarCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>
        <nav aria-label="Admin Portal navigation" className="flex-1 space-y-1 p-2">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.href === '/admin'
                ? pathname === '/admin'
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
            const className = `flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
              isActive
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            }`;

            if (item.crossZone) {
              return (
                <a key={item.href} href={item.href} className={className}>
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {!sidebarCollapsed && <span>{item.label}</span>}
                </a>
              );
            }

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? 'page' : undefined}
                className={className}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {!sidebarCollapsed && <span>{item.label}</span>}
              </Link>
            );
          })}
        </nav>
      </aside>

      <div className="flex flex-1 flex-col overflow-hidden">
        <NavigationBar
          title="Admin Portal"
          user={
            user
              ? {
                  name: user.fullName || 'Admin User',
                  email: user.primaryEmailAddress?.emailAddress || '',
                  imageUrl: user.imageUrl,
                }
              : undefined
          }
        />

        <div className="flex-1 overflow-y-auto bg-muted/10 p-6">
          {children}
        </div>
      </div>
    </div>
  );
}
