"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Bot, CalendarDays, ExternalLink, FileDown, FileText, GitBranch, Globe, NotebookPen } from "lucide-react";
import { downloadFile, errorMessage } from "@/lib/api/client";
import type { ProjectDetail } from "@/lib/api/types";
import { formatBytes } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/feedback";
import { Card, StatCard } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";

/** Key facts about a project plus its quick actions (Ask AI, report, AI-agent context export). */
export function ProjectProfile({ project }: { project: ProjectDetail }) {
  const toast = useToast();
  const [exporting, setExporting] = useState(false);
  const s = project.statistics;

  const exportContext = async () => {
    setExporting(true);
    try {
      const name = await downloadFile(`/api/v1/projects/${project._id}/context-export`, "project-context.md");
      toast.success("Context exported", name);
    } catch (err) {
      toast.error("Export failed", errorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Progress entries" value={s.progressEntries} icon={CalendarDays} hint={s.firstWorkDate ? `${s.firstWorkDate} → ${s.lastWorkDate}` : "None yet"} />
        <StatCard label="Documents" value={s.files} icon={FileText} hint={formatBytes(s.storageBytes)} />
        <StatCard label="Notes" value={s.documents} icon={NotebookPen} hint={`${s.published} published · ${s.drafts} drafts`} />
        <Card className="flex flex-col justify-center gap-2 p-4">
          <Link href={`/assistant?project=${project._id}`} className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline">
            <Bot className="h-3.5 w-3.5" /> Ask AI about this project
          </Link>
          <Link href={`/reports`} className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline">
            <FileDown className="h-3.5 w-3.5" /> Progress report
          </Link>
          <Button size="sm" variant="outline" onClick={exportContext} loading={exporting} className="justify-start" data-tip="Markdown brief for Claude Code / AI coding agents, built only from your records">
            <FileDown className="h-3.5 w-3.5" /> Export context for AI agents
          </Button>
        </Card>
      </div>

      {(project.technologies.length > 0 || project.repositoryUrl || project.deploymentUrl) && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {project.technologies.map((t) => (
            <Badge key={t}>{t}</Badge>
          ))}
          {project.repositoryUrl && (
            <a href={project.repositoryUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-foreground-muted hover:text-foreground">
              <GitBranch className="h-3.5 w-3.5" /> Repository <ExternalLink className="h-3 w-3" />
            </a>
          )}
          {project.deploymentUrl && (
            <a href={project.deploymentUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-foreground-muted hover:text-foreground">
              <Globe className="h-3.5 w-3.5" /> Deployment <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}
    </div>
  );
}
