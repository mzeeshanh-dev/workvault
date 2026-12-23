"use client";

import React from "react";
import Link from "next/link";
import { FolderGit2 } from "lucide-react";
import { PageHeader } from "@/components/ui/layout";
import { DocumentList } from "@/components/documents/document-list";

export default function DocumentsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Documents"
        description="All documentation across the projects in this workspace."
        actions={
          <Link href="/projects" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface-elevated px-3 text-xs font-medium text-foreground hover:border-border-light">
            <FolderGit2 className="h-3.5 w-3.5 text-primary" /> Choose a project to add a document
          </Link>
        }
      />
      <DocumentList />
    </div>
  );
}
