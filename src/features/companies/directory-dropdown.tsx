"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { MapPin, Search } from "lucide-react";
import type { DirectoryTargetOption } from "./company-profile-form";
import { searchDirectoryTargets } from "./directory-target-search";
import styles from "./directory-dropdown.module.css";

type DirectoryDropdownProps = {
  targets: DirectoryTargetOption[];
  value: string;
  selectedValue: string;
  id: string;
  ariaLabel: string;
  placeholder: string;
  searchPrompt: string;
  noResultsLabel: string;
  clearSelectionLabel: string;
  selectedCaption: string;
  resultSummary: (shown: number, total: number) => string;
  onSelect: (target: DirectoryTargetOption) => void;
  onClear: () => void;
};

const maximumVisibleResults = 8;

export function DirectoryDropdown({
  targets,
  value,
  selectedValue,
  id,
  ariaLabel,
  placeholder,
  searchPrompt,
  noResultsLabel,
  clearSelectionLabel,
  selectedCaption,
  resultSummary,
  onSelect,
  onClear,
}: DirectoryDropdownProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const search = useMemo(
    () => searchDirectoryTargets(targets, query, maximumVisibleResults),
    [targets, query],
  );

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: PointerEvent) {
      if (
        rootRef.current &&
        event.target instanceof Node &&
        !rootRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open]);

  function choose(index: number) {
    const target = search.results[index];
    if (!target) return;
    onSelect(target);
    setQuery("");
    setOpen(false);
    setActiveIndex(-1);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" && search.results.length > 0) {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((current) =>
        Math.min(current + 1, search.results.length - 1),
      );
    } else if (event.key === "ArrowUp" && search.results.length > 0) {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((current) => Math.max(current - 1, 0));
    } else if (
      event.key === "Enter" &&
      open &&
      search.results.length > 0
    ) {
      event.preventDefault();
      choose(activeIndex >= 0 ? activeIndex : 0);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setQuery("");
      setOpen(false);
    }
  }

  const hasQuery = query.trim().length > 0;
  const listboxId = `${id}-results`;

  return (
    <div className={styles.root} ref={rootRef}>
      {value ? (
        <div className={styles.selected}>
          <div className={styles.selectedCopy}>
            <span className={styles.selectedCaption}>{selectedCaption}</span>
            <span className={styles.selectedName}>{value}</span>
          </div>
          <button
            className={styles.clearButton}
            onClick={() => {
              onClear();
              setQuery("");
              setOpen(false);
              setActiveIndex(0);
            }}
            type="button"
          >
            {clearSelectionLabel}
          </button>
        </div>
      ) : null}

      <div className={styles.searchField}>
        <Search aria-hidden="true" className={styles.searchIcon} size={17} />
        <input
          aria-activedescendant={
            open && hasQuery && activeIndex >= 0 && search.results[activeIndex]
              ? `${id}-option-${activeIndex}`
              : undefined
          }
          aria-autocomplete="list"
          aria-controls={listboxId}
          aria-expanded={open && hasQuery}
          aria-haspopup="listbox"
          autoComplete="off"
          className={styles.searchInput}
          id={id}
          onChange={(event) => {
            setQuery(event.currentTarget.value);
            setActiveIndex(-1);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          ref={inputRef}
          role="combobox"
          type="search"
          value={query}
          aria-label={ariaLabel}
        />
      </div>

      {open && !hasQuery ? (
        <p className={styles.feedback} role="status">
          {searchPrompt}
        </p>
      ) : null}

      {open && hasQuery ? (
        <div className={styles.resultPanel}>
          {search.results.length > 0 ? (
            <>
              <p className={styles.resultSummary} role="status">
                {resultSummary(search.results.length, search.total)}
              </p>
              <ul
                aria-label={ariaLabel}
                className={styles.resultList}
                id={listboxId}
                role="listbox"
              >
                {search.results.map((target, index) => (
                  <li
                    aria-selected={target.value === selectedValue}
                    className={styles.resultItem}
                    data-active={index === activeIndex ? "true" : "false"}
                    id={`${id}-option-${index}`}
                    key={target.value}
                    onClick={() => choose(index)}
                    onMouseDown={(event) => event.preventDefault()}
                    role="option"
                  >
                    <span className={styles.resultName}>{target.name}</span>
                    <span className={styles.resultMeta}>
                      {target.locationLabel ? (
                        <>
                          <MapPin aria-hidden="true" size={12} />
                          {target.locationLabel}
                        </>
                      ) : null}
                      {target.categories.length > 0
                        ? ` · ${target.categories.slice(0, 2).join(" · ")}`
                        : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className={styles.resultEmpty} role="status">
              {noResultsLabel}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
