"use client";

import { useEffect, useState } from "react";
import { Download, ExternalLink, Share2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { buildWhatsAppChatUrl } from "./whatsapp-share";

type Props = {
  resumeId: string;
  phone: string;
  jobTitle: string;
  className?: string;
};

export function WhatsAppCvShareButton({
  resumeId,
  phone,
  jobTitle,
  className,
}: Props) {
  const copy = useTranslations("CandidateDashboard.whatsappShare");
  const [cvFile, setCvFile] = useState<File | null>(null);
  const [canShareFile, setCanShareFile] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [status, setStatus] = useState<"idle" | "ready" | "shared" | "cancelled" | "failed">("idle");

  const downloadHref = `/api/resumes/${encodeURIComponent(resumeId)}/download`;
  const message = copy("prefilledMessage", { jobTitle });
  const whatsappUrl = buildWhatsAppChatUrl(phone, message);

  useEffect(() => {
    let cancelled = false;

    async function preparePrivatePdf() {
      if (
        typeof navigator === "undefined" ||
        typeof navigator.share !== "function" ||
        typeof navigator.canShare !== "function"
      ) {
        setLoading(false);
        setCanShareFile(false);
        return;
      }

      try {
        const response = await fetch(downloadHref, {
          credentials: "same-origin",
          cache: "no-store",
        });
        if (!response.ok) {
          throw new Error("The candidate-owned CV could not be loaded.");
        }

        const blob = await response.blob();
        if (blob.type !== "application/pdf" || blob.size === 0) {
          throw new Error("The CV response was not a valid PDF.");
        }

        const file = new File([blob], "isbulKKTC-CV.pdf", {
          type: "application/pdf",
          lastModified: Date.now(),
        });
        if (cancelled) return;

        setCvFile(file);
        setCanShareFile(navigator.canShare({ files: [file] }));
        setStatus("ready");
      } catch {
        if (!cancelled) {
          setCanShareFile(false);
          setStatus("failed");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void preparePrivatePdf();
    return () => {
      cancelled = true;
    };
  }, [downloadHref]);

  function shareCv() {
    if (!cvFile || typeof navigator.share !== "function") return;

    // Invoke share synchronously from the click handler while transient user
    // activation is present. A resolved share promise is not proof of delivery.
    const shareRequest = navigator.share({
      files: [cvFile],
      title: copy("shareTitle", { jobTitle }),
      text: message,
    });

    setSharing(true);
    void shareRequest
      .then(() => setStatus("shared"))
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") {
          setStatus("cancelled");
          return;
        }
        setStatus("failed");
      })
      .finally(() => setSharing(false));
  }

  return (
    <section className={`candidate-whatsapp-cv-share${className ? ` ${className}` : ""}`} aria-labelledby="candidate-whatsapp-cv-share-title">
      <h3 id="candidate-whatsapp-cv-share-title">{copy("title")}</h3>
      <p>{copy("description")}</p>

      {canShareFile ? (
        <button
          className="button button-primary"
          type="button"
          disabled={loading || sharing || !cvFile}
          onClick={shareCv}
        >
          <Share2 size={16} aria-hidden="true" />
          {sharing ? copy("sharing") : copy("shareButton")}
        </button>
      ) : (
        <div className="candidate-whatsapp-cv-share-actions">
          <a className="button button-primary" href={downloadHref}>
            <Download size={16} aria-hidden="true" />
            {copy("downloadButton")}
          </a>
          {whatsappUrl ? (
            <a
              className="button button-outline"
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLink size={16} aria-hidden="true" />
              {copy("openWhatsApp")}
            </a>
          ) : null}
        </div>
      )}

      {loading ? <p role="status">{copy("preparing")}</p> : null}
      {status === "shared" ? <p role="status">{copy("shareOpened")}</p> : null}
      {status === "cancelled" ? <p role="status">{copy("shareCancelled")}</p> : null}
      {status === "failed" ? <p role="status">{copy("shareFallback")}</p> : null}
      {!canShareFile && !loading && whatsappUrl ? (
        <p>{copy("manualInstructions")}</p>
      ) : null}
      <p className="candidate-whatsapp-cv-share-note">{copy("notDelivered")}</p>
    </section>
  );
}
