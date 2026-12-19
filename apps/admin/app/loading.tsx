export default function Loading() {
  return (
    <main className="container mx-auto flex min-h-[50vh] items-center justify-center p-6">
      <div role="status" aria-live="polite" className="text-center">
        <p className="text-base font-medium text-gray-700">Loading admin portal...</p>
      </div>
    </main>
  );
}
