import type { Metadata } from 'next';
import { ClerkProvider } from '@clerk/nextjs';
import { QueryProvider, ToastProvider } from '@aah/ui';
import { StudentNav } from '../components/student-nav';
import './globals.css';

export const metadata: Metadata = {
  title: 'Student Portal - Athletic Academics Hub',
  description: 'Student-athlete portal for academic support and resources',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ClerkProvider signInUrl="/student/sign-in" afterSignOutUrl="/student/sign-in">
      <html lang="en">
        <body>
          <QueryProvider>
            <StudentNav />
            {children}
            <ToastProvider />
          </QueryProvider>
        </body>
      </html>
    </ClerkProvider>
  );
}
