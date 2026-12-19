import Link from 'next/link';

export default function StudentNotFound() {
  return (
    <div className="container mx-auto max-w-lg space-y-4 p-6">
      <h1 className="text-2xl font-bold">Page not found</h1>
      <p className="text-sm text-gray-600">
        The requested student portal page could not be found.
      </p>
      <Link
        href="/dashboard"
        className="inline-flex items-center rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
      >
        Back to Dashboard
      </Link>
    </div>
  );
}
