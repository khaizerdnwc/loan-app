"use client";

import { ProblemCode } from "@loan/core";
import { Card } from "@loan/ui";
import type { ReactNode } from "react";
import { LoadState } from "@/components/load-state";
import type { Resource } from "@/lib/use-api";

/**
 * One Dashboard card's source (UX-5). A source the role does not read (never fetched) and a
 * 403 both leave the card out: no error text, no alert. Any other failure shows that card's own
 * error with "Try again" (`LoadState`), never a zero or a blank; the other cards are unaffected.
 * While loading, the card is the shared loading box.
 */
export function Slot<T>({
  resource,
  title,
  children,
}: {
  resource: Resource<T>;
  /** The card's name, shown over its error. */
  title: string;
  children: (data: T) => ReactNode;
}) {
  if (resource.errorCode === ProblemCode.Forbidden) return null;
  if (resource.data) return <>{children(resource.data)}</>;
  if (resource.error) {
    return (
      <Card title={title}>
        <LoadState
          loading={false}
          error={resource.error}
          code={resource.errorCode}
          onRetry={() => void resource.reload()}
        />
      </Card>
    );
  }
  if (resource.loading) {
    return <LoadState loading error={null} onRetry={() => void resource.reload()} />;
  }
  // Not fetched: the role does not read this source.
  return null;
}
