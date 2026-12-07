interface SkeletonProps {
  className?: string;
}

/** Base shimmer block (theme `.skeleton` gradient) — size/shape via `className`. */
export function Skeleton({ className = "" }: SkeletonProps) {
  return <div className={`skeleton ${className}`} />;
}

/** Pill-shaped shimmer, e.g. for status tags. */
export function SkeletonBadge({ className = "" }: SkeletonProps) {
  return <div className={`skeleton rounded-full ${className}`} />;
}

/** Single line of text. */
export function SkeletonText({ className = "" }: SkeletonProps) {
  return <div className={`skeleton h-3 rounded ${className}`} />;
}

/** Card-shaped placeholder for mobile list views. */
export function SkeletonListCard() {
  return (
    <div className="p-4 space-y-3 border-b border-border-light/60 last:border-0">
      <div className="flex items-start justify-between">
        <div className="space-y-1.5">
          <Skeleton className="h-3.5 w-28 rounded" />
          <div className="flex gap-1.5">
            <SkeletonBadge className="h-4 w-16" />
            <Skeleton className="h-4 w-8 rounded" />
          </div>
        </div>
        <div className="space-y-1.5">
          <Skeleton className="h-3.5 w-16 rounded ml-auto" />
          <SkeletonText className="w-10 ml-auto" />
        </div>
      </div>
      <div className="pt-1 flex items-center justify-between border-t border-border-light/50">
        <div className="flex gap-3">
          <SkeletonText className="w-20" />
          <SkeletonText className="w-16" />
        </div>
        <SkeletonText className="w-24" />
      </div>
    </div>
  );
}

/** Placeholder for PageHeader stat pills until the first response arrives. */
export function SkeletonStats({ count = 4 }: { count?: number }) {
  return (
    <div className="flex items-center gap-4 flex-wrap" aria-busy="true" aria-label="Loading summary">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className="h-4 w-20 rounded" />
      ))}
    </div>
  );
}
