"use client";

import { useEffect, useState } from "react";

export default function DocumentPdfPreview({
  src,
  title,
  revision,
}: {
  src: string;
  title: string;
  revision: number;
}) {
  const [attempt, setAttempt] = useState(0);
  const [preview, setPreview] = useState<{ url?: string; error?: string }>({});
  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    let active = true;
    async function load() {
      setPreview({});
      try {
        const response = await fetch(src, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) {
          const body = await response.json().catch(() => null);
          throw Error(
            typeof body?.error === "string"
              ? body.error
              : "Could not load this PDF. Try again or download it.",
          );
        }
        const file = await response.blob();
        if ((await file.slice(0, 5).text()) !== "%PDF-")
          throw Error(
            "The document could not be previewed. Try again or download it.",
          );
        if (!active) return;
        url = URL.createObjectURL(
          new Blob([file], { type: "application/pdf" }),
        );
        setPreview({ url });
      } catch (error) {
        if (active && !controller.signal.aborted)
          setPreview({
            error:
              error instanceof Error
                ? error.message
                : "Could not load this PDF.",
          });
      }
    }
    void load();
    return () => {
      active = false;
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [src, revision, attempt]);
  if (preview.error)
    return (
      <div className="paperwork-preview-state" role="alert">
        <p>{preview.error}</p>
        <button
          type="button"
          className="button secondary"
          onClick={() => setAttempt((value) => value + 1)}
        >
          Try again
        </button>
      </div>
    );
  if (!preview.url)
    return (
      <div className="paperwork-preview-state" role="status">
        Loading document…
      </div>
    );
  return (
    <iframe title={title} src={preview.url} className="paperwork-preview" />
  );
}
