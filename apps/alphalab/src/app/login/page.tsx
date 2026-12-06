export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const params = await searchParams;
  return (
    <div className="min-h-[70vh] flex items-center justify-center">
      <div className="w-full max-w-sm bg-surface border border-border rounded-lg p-8">
        <h1 className="text-lg font-semibold mb-1">AlphaLab</h1>
        <p className="text-sm text-muted mb-6">Enter the passcode to continue.</p>
        {/* A plain form action isn't prefixed by basePath, so add it by hand. */}
        <form method="POST" action={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/login`} className="space-y-4">
          <input type="hidden" name="next" value={params.next ?? "/"} />
          <input type="password" name="passcode" autoFocus placeholder="Passcode" className="w-full rounded-md border border-border bg-bg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
          {params.error && <p className="text-sm text-bad">That passcode wasn&apos;t right.</p>}
          <button type="submit" className="w-full rounded-md bg-accent text-white py-2 text-sm font-medium hover:opacity-90">
            Enter
          </button>
        </form>
      </div>
    </div>
  );
}
