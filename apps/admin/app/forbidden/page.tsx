import Link from 'next/link';

// Intentionally unguarded: forbidden users are redirected here, so guarding it would loop.
export default function ForbiddenPage() {
  return (
    <main className="container mx-auto max-w-xl p-6">
      <h1 className="text-2xl font-bold">Access denied</h1>
      <p className="mt-2">
        Your account role does not have access to this area. If you think this is a mistake,
        contact an administrator, or sign out and sign in with a different account.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link
          href="/sign-in"
          className="inline-flex items-center rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          Back to Sign In
        </Link>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Leave the portal basePath for the main application. */}
        <a
          href="/"
          className="inline-flex items-center rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
        >
          Return Home
        </a>
      </div>
    </main>
  );
}
