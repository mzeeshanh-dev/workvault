"use client";

import React, { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/ui/layout";
import { DocumentLibrary } from "@/components/library/document-library";

/** Uploaded project documents across the workspace (`?file=<id>` highlights one, e.g. from a citation). */
function DocumentsView() {
  const highlight = useSearchParams()?.get("file") ?? undefined;
  return (
    <div className="space-y-6">
      <PageHeader title="Documents" description="Files you uploaded for your projects. Their text and extracted knowledge are searchable by Ask AI; deleting a file removes both." />
      <DocumentLibrary highlightId={highlight} />
    </div>
  );
}

export default function DocumentsPage() {
  return (
    <Suspense>
      <DocumentsView />
    </Suspense>
  );
}
