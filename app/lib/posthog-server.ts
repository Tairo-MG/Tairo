import { PostHog } from "posthog-node";
import { POSTHOG_API_HOST, POSTHOG_KEY } from "@/lib/posthog";

let client: PostHog | null = null;

export function getPostHogServer(): PostHog | null {
  if (!POSTHOG_KEY) return null;

  if (!client) {
    client = new PostHog(POSTHOG_KEY, {
      host: POSTHOG_API_HOST,
      flushAt: process.env.NODE_ENV === "production" ? 20 : 1,
      flushInterval: process.env.NODE_ENV === "production" ? 10_000 : 0,
    });
  }

  return client;
}

export async function captureServerEvent(
  distinctId: string,
  event: string,
  properties?: Record<string, unknown>
): Promise<void> {
  const posthog = getPostHogServer();
  if (!posthog) return;

  posthog.capture({ distinctId, event, properties });
  await posthog.flush();
}

/** Propriétés non identifiante uniquement (pas d’email / nom). */
export async function identifyServerUser(
  distinctId: string,
  properties: Record<string, unknown>
): Promise<void> {
  const posthog = getPostHogServer();
  if (!posthog) return;

  posthog.identify({ distinctId, properties });
  await posthog.flush();
}

/**
 * Supprime la personne PostHog (droit à l’effacement).
 * Requiert POSTHOG_PERSONAL_API_KEY + POSTHOG_PROJECT_ID.
 */
export async function deleteServerPerson(distinctId: string): Promise<void> {
  const personalApiKey = process.env.POSTHOG_PERSONAL_API_KEY?.trim();
  const projectId = process.env.POSTHOG_PROJECT_ID?.trim();
  if (!personalApiKey || !projectId) return;

  const host = POSTHOG_API_HOST.replace(/\/$/, "");
  const listUrl = new URL(`${host}/api/projects/${projectId}/persons/`);
  listUrl.searchParams.set("distinct_id", distinctId);

  const listRes = await fetch(listUrl, {
    headers: { Authorization: `Bearer ${personalApiKey}` },
  });
  if (!listRes.ok) return;

  const payload = (await listRes.json()) as {
    results?: Array<{ id: string | number }>;
  };
  const personId = payload.results?.[0]?.id;
  if (personId == null) return;

  await fetch(`${host}/api/projects/${projectId}/persons/${personId}/`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${personalApiKey}` },
  });
}
