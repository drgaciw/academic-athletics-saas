import type { Metadata } from 'next';
import { ClerkProvider } from '@clerk/nextjs';
import { ToastProvider } from '@aah/ui';
import { AdminNav } from '../components/admin-nav';
import './globals.css';

export const metadata: Metadata = {
  title: 'Admin Portal - Athletic Academics Hub',
  description: 'Administrative portal for program management and analytics',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ClerkProvider
      signInUrl="/admin/sign-in"
      signUpUrl="/admin/sign-up"
      afterSignOutUrl="/admin/sign-in"
    >
      <html lang="en">
        <body>
          <AdminNav />
          {children}
          <ToastProvider />
        </body>
      </html>
    </ClerkProvider>
  );
}
