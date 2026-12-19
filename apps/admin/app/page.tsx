import { redirect } from 'next/navigation';

export default function AdminHome() {
  // basePath '/admin' is prepended automatically by Next.js
  redirect('/dashboard');
}
