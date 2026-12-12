"use client";

import { useEffect, useRef } from "react";
import { useConsent } from "@/components/analytics/consent-context";
import {
  configureConversionTracking,
  trackConversion,
  type ConversionEventName,
  type ConversionEventParams,
} from "./conversion";

/**
 * Fires a conversion the first time a form's server action reports success.
 * The consent snapshot is read directly here so a first-render success cannot
 * race the later PWA runtime effect that also wires analytics consent.
 */
export function useTrackConversionOnSuccess(
  status: string,
  event: ConversionEventName,
  params: ConversionEventParams = {},
): void {
  const fired = useRef(false);
  const { mounted, consent } = useConsent();

  useEffect(() => {
    if (!mounted || status !== "success" || fired.current) return;
    fired.current = true;
    configureConversionTracking({ analyticsConsent: consent.analytics });
    if (consent.analytics) trackConversion(event, params);
  }, [mounted, status, event, params, consent.analytics]);
}

/**
 * Reports a conversion only when the named URL marker is present, then strips
 * it. A consented event is queued in memory if the GA bootstrap has not run yet;
 * a rejected/undecided visitor's marker is consumed without transmitting data.
 */
export function MarkerConversion({
  marker,
  event,
  params = {},
}: {
  marker: string;
  event: ConversionEventName;
  params?: ConversionEventParams;
}) {
  const fired = useRef(false);
  const { mounted, consent } = useConsent();

  useEffect(() => {
    if (!mounted || fired.current) return;
    fired.current = true;

    const url = new URL(window.location.href);
    if (!url.searchParams.has(marker)) return;

    configureConversionTracking({ analyticsConsent: consent.analytics });
    if (consent.analytics) trackConversion(event, params);

    url.searchParams.delete(marker);
    window.history.replaceState(window.history.state, "", url.toString());
    // Runs once per mount by design; the marker is consumed above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, consent.analytics]);

  return null;
}
