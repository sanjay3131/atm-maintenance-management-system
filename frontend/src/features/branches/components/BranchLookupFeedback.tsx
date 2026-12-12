import { Button } from "@/components/ui/button";

export default function BranchLookupFeedback({
  label,
  enabled = true,
  isLoading,
  isError,
  isFetching,
  count,
  emptyMessage,
  onRetry,
}: {
  label: string;
  enabled?: boolean;
  isLoading: boolean;
  isError: boolean;
  isFetching: boolean;
  count: number;
  emptyMessage: string;
  onRetry: () => void;
}) {
  if (!enabled) return null;
  if (isLoading) {
    return (
      <p className="mt-1 text-sm text-muted-foreground" role="status">
        Loading {label.toLowerCase()}...
      </p>
    );
  }
  if (isError) {
    return (
      <div className="mt-2 flex items-center justify-between gap-3" role="alert">
        <p className="text-sm text-destructive">
          {label} could not be loaded.
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={onRetry}
          disabled={isFetching}
        >
          {isFetching ? "Retrying..." : `Retry ${label.toLowerCase()}`}
        </Button>
      </div>
    );
  }
  if (count === 0) {
    return (
      <p className="mt-1 text-sm text-muted-foreground" role="status">
        {emptyMessage}
      </p>
    );
  }
  return null;
}
