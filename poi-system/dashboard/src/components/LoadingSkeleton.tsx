export function LoadingSkeleton({ rows = 3, className = "" }: { rows?: number; className?: string }) {
  return (
    <div className={`space-y-3 ${className}`}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="animate-pulse flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-slate-700/50" />
          <div className="flex-1 space-y-2">
            <div className="h-3 bg-slate-700/50 rounded w-3/4" />
            <div className="h-2 bg-slate-700/30 rounded w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function CardSkeleton() {
  return (
    <div className="card-bg rounded-xl p-5 animate-pulse">
      <div className="flex items-center gap-3 mb-3">
        <div className="w-9 h-9 rounded-lg bg-slate-700/50" />
        <div className="h-3 bg-slate-700/50 rounded w-20" />
      </div>
      <div className="h-7 bg-slate-700/50 rounded w-16 mb-1" />
      <div className="h-2 bg-slate-700/30 rounded w-24" />
    </div>
  );
}

export function TableSkeleton({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div className="space-y-2 p-5">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="animate-pulse flex items-center gap-4">
          {Array.from({ length: cols }).map((_, j) => (
            <div
              key={j}
              className="h-3 bg-slate-700/40 rounded"
              style={{ width: `${20 + Math.random() * 30}%` }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ icon, title, description }: { icon: React.ReactNode; title: string; description: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 px-8 text-center">
      <div className="p-4 rounded-2xl bg-slate-800/50 text-slate-500 mb-4">
        {icon}
      </div>
      <h3 className="text-sm font-semibold text-primary mb-1">{title}</h3>
      <p className="text-xs text-muted max-w-xs">{description}</p>
    </div>
  );
}
