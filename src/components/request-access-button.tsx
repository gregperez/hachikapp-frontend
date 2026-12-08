"use client";

import { api, ApiError, dataOf, errorMessage } from "@/lib/api";
import { requestByTag, requestNotSent } from "@/lib/access";
import type { ApiEnvelope, User } from "@/lib/types";
import { useEffect, useState } from "react";

const NEUTRAL = "Listo. Si corresponde, avisamos a los dueños. Te llegará un aviso cuando respondan.";
const TOO_MANY = "Demasiados intentos, intenta más tarde";

/**
 * Shown on the public profile only to a signed-in, verified vet. Any failure
 * to learn the session (401, network, bad payload) just means no button.
 */
export function RequestAccessButton({ code }: { code: string }) {
  const [eligible, setEligible] = useState(false);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    api<ApiEnvelope<User>>("v1/users/me")
      .then((envelope) => {
        const user = dataOf(envelope);
        if (!cancelled && user?.accountType === "vet" && user.verified === true) setEligible(true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (!eligible) return null;

  async function request() {
    if (sending || done) return;
    setSending(true);
    setMessage("");
    setError("");
    try {
      await requestByTag(code);
      setDone(true);
      setMessage(NEUTRAL);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 429) {
        setMessage(TOO_MANY);
      } else if (requestNotSent(caught)) {
        // Nothing was sent (network, 5xx, 401, 403): say so instead of pretending it worked.
        setError(errorMessage(caught));
      } else {
        // Same answer for 404/409 and the like, so the outcome never reveals whether a pet matched.
        setDone(true);
        setMessage(NEUTRAL);
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="public-card">
      <button className="button secondary button-large public-action" type="button" onClick={request} disabled={sending || done}>
        Solicitar acceso
      </button>
      {message && <p className="public-note" role="status">{message}</p>}
      {error && <p className="public-error" role="alert">{error}</p>}
    </section>
  );
}
