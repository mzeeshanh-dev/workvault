"use client";

import React, { useState } from "react";
import { ApiError, errorMessage } from "@/lib/api/client";
import type { ProgressEntry } from "@/lib/api/types";
import { useUpdateEntry } from "@/hooks/use-progress";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form";
import { Alert } from "@/components/ui/feedback";
import { DatePicker } from "@/components/ui/date-picker";
import { todayLocal } from "@/lib/time/periods";

/**
 * Edits the user's own text. The server keeps the previous text as a version and rejects the
 * save with 409 if someone else changed the entry first (optimistic concurrency).
 */
export function EntryEditor({ entry, onDone }: { entry: ProgressEntry; onDone: () => void }) {
  const update = useUpdateEntry(entry.id);
  const [text, setText] = useState(entry.originalInput);
  const [workDate, setWorkDate] = useState(entry.workDate);
  const [tags, setTags] = useState(entry.tags.join(", "));
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await update.mutateAsync({
        originalInput: text.trim() !== entry.originalInput ? text.trim() : undefined,
        workDate: workDate !== entry.workDate ? workDate : undefined,
        tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
        expectedRevision: entry.revision,
      });
      onDone();
    } catch (err) {
      if (err instanceof ApiError && err.code === "REVISION_CONFLICT") setConflict(true);
      setError(errorMessage(err));
    }
  };

  return (
    <form onSubmit={save} className="space-y-3">
      <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} aria-label="Original note" />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Work date" htmlFor="edit-date">
          <DatePicker id="edit-date" value={workDate} onChange={setWorkDate} max={todayLocal()} />
        </Field>
        <Field label="Tags" htmlFor="edit-tags">
          <Input id="edit-tags" value={tags} onChange={(e) => setTags(e.target.value)} />
        </Field>
      </div>
      {error && (
        <Alert tone={conflict ? "warning" : "danger"} title={conflict ? "Changed elsewhere" : undefined}>
          {error} {conflict && "Copy your text, reload the page, and apply it again."}
        </Alert>
      )}
      <p className="text-xs text-foreground-subtle">Your previous text is kept in the entry&apos;s history. Changed text is structured again by AI.</p>
      <div className="flex justify-end gap-2">
        <Button onClick={onDone} variant="ghost">
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={update.isPending} disabled={!text.trim()}>
          Save changes
        </Button>
      </div>
    </form>
  );
}
