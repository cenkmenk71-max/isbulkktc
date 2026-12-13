"use client";

import dynamic from "next/dynamic";
import { ChevronDown } from "lucide-react";
import { useFormatter } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";
import type { SectorExplorerProps } from "@/components/home/sector-explorer";

const LazySectorExplorer = dynamic(
  () => import("@/components/home/sector-explorer").then((module) => module.SectorExplorer),
  {
    ssr: false,
    loading: () => <div className="sector-explorer-loading" aria-hidden="true" />,
  },
);

type SectorDirectoryProps = {
  explorer: SectorExplorerProps;
  featured: ReactNode;
  itemCount: number;
  openLabel: string;
  closeLabel: string;
};

export function SectorDirectory({
  explorer,
  featured,
  itemCount,
  openLabel,
  closeLabel,
}: SectorDirectoryProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const format = useFormatter();

  // Load the searchable directory only after the visitor requests it.
  useEffect(() => {
    if (!isOpen) return;
    const frame = requestAnimationFrame(() => {
      window.dispatchEvent(new Event("isbulkktc:motion-refresh"));
    });
    return () => cancelAnimationFrame(frame);
  }, [isOpen]);

  return (
    <div className="sector-directory">
      <button
        className="sector-directory-trigger"
        type="button"
        aria-expanded={isOpen}
        aria-controls="sector-directory-panel"
        onClick={() => {
          if (!isOpen) setHasOpened(true);
          setIsOpen((current) => !current);
        }}
      >
        <span>{isOpen ? closeLabel : openLabel}</span>
        <span className="sector-directory-count">
          {format.number(itemCount)}
        </span>
        <ChevronDown size={17} aria-hidden="true" />
      </button>
      <div className="sector-featured-grid" hidden={isOpen}>
        {featured}
      </div>
      <div
        className="sector-directory-panel"
        id="sector-directory-panel"
        hidden={!isOpen}
      >
        {hasOpened ? <LazySectorExplorer {...explorer} /> : null}
      </div>
    </div>
  );
}
