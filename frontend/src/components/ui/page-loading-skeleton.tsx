export function PageLoadingSkeleton() {
  return (
    <div className="space-y-8 animate-pulse">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <div className="h-7 w-56 rounded-lg bg-slate-200/80" />
          <div className="h-4 w-80 max-w-full rounded-md bg-slate-100" />
        </div>
        <div className="h-9 w-36 rounded-lg bg-slate-200/80" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((item) => (
          <div
            key={item}
            className="h-24 rounded-xl border border-slate-200/70 bg-white p-5"
          >
            <div className="h-3.5 w-24 rounded bg-slate-100" />
            <div className="mt-4 h-6 w-16 rounded bg-slate-200/80" />
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-slate-200/70 bg-white p-6 space-y-4">
        <div className="h-4 w-40 rounded bg-slate-200/80" />
        <div className="space-y-3 pt-2">
          {[1, 2, 3, 4].map((row) => (
            <div key={row} className="h-10 rounded-lg bg-slate-100/80" />
          ))}
        </div>
      </div>
    </div>
  );
}
