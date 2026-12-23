"use client";

import React from "react";
import { PageHeader } from "@/components/ui/layout";
import { FilesPanel } from "@/components/files/files-panel";

export default function VaultPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Vault"
        description="Private files from every project in this workspace. Downloads use signed links that expire after five minutes. Upload from a project's Files tab."
      />
      <FilesPanel />
    </div>
  );
}
