"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, errorMessage } from "@/lib/api/client";
import type { DocumentSaveResult, DocumentStatus } from "@/lib/api/types";

export type SaveStatus = "saved" | "unsaved" | "saving" | "error" | "conflict";

export interface DocumentPayload {
  title: string;
  type: string;
  status: DocumentStatus;
  content: Record<string, unknown>;
}

interface Options {
  documentId: string;
  initialRevision: number;
  getPayload: () => DocumentPayload;
  onSaved?: (result: DocumentSaveResult) => void;
  debounceMs?: number;
}

const RETRY_DELAY_MS = 8000;

/**
 * Autosave with optimistic concurrency.
 *
 * - Debounced: a save starts `debounceMs` after the last edit, never per keystroke.
 * - Serialized: at most one request is in flight. Edits made meanwhile are sent afterwards,
 *   using the revision returned by the previous save, so requests can never race each other.
 * - Edit counter: a response only marks the document "saved" if no edits happened since that
 *   request was sent; otherwise it stays "unsaved" and another save follows.
 * - The editor's content is never replaced by a save response, so a failed save loses nothing.
 * - 409 (changed elsewhere) stops autosave and is surfaced as "conflict".
 */
export function useDocumentAutosave({ documentId, initialRevision, getPayload, onSaved, debounceMs = 1200 }: Options) {
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [error, setError] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [revision, setRevisionState] = useState(initialRevision);

  const revisionRef = useRef(initialRevision);
  const editSeq = useRef(0);
  const savedSeq = useRef(0);
  const inFlight = useRef(false);
  const queuedManual = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statusRef = useRef<SaveStatus>("saved");
  const getPayloadRef = useRef(getPayload);
  const onSavedRef = useRef(onSaved);
  getPayloadRef.current = getPayload;
  onSavedRef.current = onSaved;

  const updateStatus = (s: SaveStatus) => {
    statusRef.current = s;
    setStatus(s);
  };

  const clearTimers = () => {
    if (timer.current) clearTimeout(timer.current);
    if (retryTimer.current) clearTimeout(retryTimer.current);
    timer.current = null;
    retryTimer.current = null;
  };

  const flush = useCallback(
    async (kind: "auto" | "manual" = "auto"): Promise<boolean> => {
      if (statusRef.current === "conflict") return false;
      if (inFlight.current) {
        if (kind === "manual") queuedManual.current = true;
        return false;
      }
      const dirty = editSeq.current !== savedSeq.current;
      if (!dirty && kind === "auto") return true;

      const payload = getPayloadRef.current();
      if (!payload.title.trim()) {
        setError("A title is required before the document can be saved.");
        updateStatus("error");
        return false;
      }

      clearTimers();
      const seqAtSend = editSeq.current;
      inFlight.current = true;
      updateStatus("saving");
      setError(null);

      try {
        const result = await api<DocumentSaveResult>(`/api/v1/documents/${documentId}`, {
          method: "PATCH",
          body: { ...payload, title: payload.title.trim(), expectedRevision: revisionRef.current, saveKind: kind },
        });
        revisionRef.current = result.revision;
        setRevisionState(result.revision);
        savedSeq.current = seqAtSend;
        setLastSavedAt(new Date());
        onSavedRef.current?.(result);
        updateStatus(editSeq.current === savedSeq.current ? "saved" : "unsaved");
        return true;
      } catch (err) {
        if (err instanceof ApiError && err.code === "REVISION_CONFLICT") {
          setError(err.message);
          updateStatus("conflict");
        } else {
          setError(errorMessage(err, "Save failed"));
          updateStatus("error");
          // Transient failures retry automatically; the user can also retry immediately.
          retryTimer.current = setTimeout(() => void flush("auto"), RETRY_DELAY_MS);
        }
        return false;
      } finally {
        inFlight.current = false;
        const pendingManual = queuedManual.current;
        queuedManual.current = false;
        const settled = statusRef.current as SaveStatus; // re-read: changed during the await above
        if (settled !== "conflict" && settled !== "error" && (pendingManual || editSeq.current !== savedSeq.current)) {
          void flush(pendingManual ? "manual" : "auto");
        }
      }
    },
    [documentId]
  );

  /** Call on every content/title/status change. */
  const markDirty = useCallback(() => {
    editSeq.current += 1;
    if (statusRef.current === "conflict") return;
    if (!inFlight.current) updateStatus("unsaved");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush("auto"), debounceMs);
  }, [flush, debounceMs]);

  /** After an external change (e.g. version restore) adopt the server state as the new baseline. */
  const resetBaseline = useCallback((rev: number) => {
    clearTimers();
    revisionRef.current = rev;
    setRevisionState(rev);
    savedSeq.current = editSeq.current;
    setError(null);
    updateStatus("saved");
  }, []);

  const isDirty = useCallback(() => editSeq.current !== savedSeq.current || inFlight.current, []);
  /** Latest server revision (may be newer than the rendered `revision` within the same tick). */
  const getRevision = useCallback(() => revisionRef.current, []);

  // Best-effort save when leaving the page through in-app navigation.
  useEffect(() => {
    return () => {
      clearTimers();
      if (editSeq.current !== savedSeq.current && !inFlight.current && statusRef.current !== "conflict") {
        const payload = getPayloadRef.current();
        if (payload.title.trim()) {
          void api(`/api/v1/documents/${documentId}`, {
            method: "PATCH",
            body: { ...payload, expectedRevision: revisionRef.current, saveKind: "auto" },
            keepalive: true,
          }).catch(() => undefined);
        }
      }
    };
  }, [documentId]);

  // Browser close/refresh with unsaved work.
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (editSeq.current !== savedSeq.current || inFlight.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, []);

  return { status, error, revision, lastSavedAt, markDirty, saveNow: flush, resetBaseline, isDirty, getRevision };
}
