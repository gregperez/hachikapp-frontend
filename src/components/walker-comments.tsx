"use client";

import { LoadingState, Notice } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { listComments } from "@/lib/access";
import { formatDateTime } from "@/lib/format";
import type { Comment } from "@/lib/types";
import { useCallback, useEffect, useRef, useState } from "react";

/** Owner view: what walkers wrote about the pet, newest first (the API already returns them in that order). */
export function WalkerComments({ petId }: { petId: string }) {
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [error, setError] = useState("");
  const scrolled = useRef(false);

  const load = useCallback(async () => {
    try {
      const result = await listComments(petId);
      setComments(Array.isArray(result) ? result : []);
      setError("");
    } catch (caught) {
      setError(errorMessage(caught));
      setComments((current) => current ?? []);
    }
  }, [petId]);

  useEffect(() => {
    void load();
  }, [load]);

  const loaded = comments !== null;
  useEffect(() => {
    if (!loaded || scrolled.current) return;
    scrolled.current = true;
    if (window.location.hash === "#comentarios") {
      const node = document.getElementById("comentarios");
      if (node && typeof node.scrollIntoView === "function") node.scrollIntoView();
    }
  }, [loaded]);

  if (!comments) return <section id="comentarios" className="panel"><LoadingState /></section>;

  return (
    <section id="comentarios" className="panel walker-comments">
      <div className="panel-heading">
        <div><h2>Comentarios de paseadores</h2><p>Lo que cuentan después de cada paseo</p></div>
      </div>
      <div className="pet-section-body">
        <Notice message={error} kind="error" />
        {!error && comments.length === 0 ? (
          <p className="pet-section-empty">Aún no hay comentarios de paseadores.</p>
        ) : (
          <ul className="pet-tag-list">
            {comments.map((comment) => (
              <li key={comment.id} className="pet-tag-row">
                <div className="pet-tag-main">
                  <strong>{comment.walkerName}</strong>
                  <p>{comment.body}</p>
                  <p><span>{formatDateTime(comment.createdAt)}</span></p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
