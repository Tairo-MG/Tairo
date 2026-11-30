"use client";

import { PostHogProvider as PHProvider, usePostHog } from "@posthog/react";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, type ReactNode } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { POSTHOG_KEY, posthogOptions } from "@/lib/posthog";
import {
  buildSafePageViewUrl,
  isAnalyticsSensitivePath,
} from "@/lib/analytics-url";

function PostHogPageView() {
  const pathname = usePathname();
  const posthog = usePostHog();

  useEffect(() => {
    if (!pathname || !posthog) return;
    if (isAnalyticsSensitivePath(pathname)) return;

    posthog.capture("$pageview", {
      $current_url: buildSafePageViewUrl(pathname),
    });
  }, [pathname, posthog]);

  return null;
}

function PostHogIdentify() {
  const { user, authChecked } = useAuth();
  const posthog = usePostHog();

  useEffect(() => {
    if (!posthog || !authChecked) return;

    if (user) {
      // Minimisation RGPD : pas d’email / nom dans PostHog (seul l’id + rôle).
      posthog.identify(user.id, { role: user.role });
      posthog.capture("$set", { $unset: ["email", "name"] });
      return;
    }

    posthog.reset();
  }, [user, authChecked, posthog]);

  return null;
}

export default function PostHogProvider({ children }: { children: ReactNode }) {
  if (!POSTHOG_KEY) {
    return children;
  }

  return (
    <PHProvider apiKey={POSTHOG_KEY} options={posthogOptions}>
      <Suspense fallback={null}>
        <PostHogPageView />
      </Suspense>
      <PostHogIdentify />
      {children}
    </PHProvider>
  );
}
