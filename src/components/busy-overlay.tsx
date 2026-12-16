"use client";

import { useEffect, useRef } from "react";

export type BusyState = {
  label: string;
  detail?: string;
} | null;

/** Strip a trailing ellipsis so the animated dots are the only progress cue. */
export function busyLabelText(label: string): string {
  return label.trim().replace(/(?:\.{3}|…)+$/u, "").trim() || "Working";
}

/**
 * Modal progress popup for async actions.
 *
 * The dimmed backdrop captures taps, focus is held on the dialog, page
 * scroll is locked, and callers keep their buttons disabled while busy.
 * Animation is CSS-only and stops under prefers-reduced-motion. Callers
 * must clear busy state in a finally block so errors never leave it stuck.
 */
export function BusyOverlay({ busy }: { busy: BusyState }) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!busy) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus({ preventScroll: true });

    const keepFocus = (event: KeyboardEvent) => {
      if (event.key === "Tab") {
        event.preventDefault();
        dialogRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener("keydown", keepFocus, true);
    return () => {
      document.removeEventListener("keydown", keepFocus, true);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.({ preventScroll: true });
    };
  }, [busy]);

  if (!busy) return null;
  const label = busyLabelText(busy.label);

  return (
    <div className="busy-overlay" data-testid="busy-overlay">
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="alertdialog"
        aria-modal="true"
        aria-busy="true"
        aria-live="polite"
        aria-label={`${label}. Please wait.`}
        className="busy-overlay-card"
      >
        <div className="busy-spinner" aria-hidden="true" />
        <p className="text-xl font-extrabold">
          {label}
          <span className="busy-dots" aria-hidden="true">
            <span>.</span>
            <span>.</span>
            <span>.</span>
          </span>
        </p>
        <p className="mt-2 text-sm font-semibold text-black/65">
          {busy.detail ?? "Please wait — do not tap again."}
        </p>
      </div>
    </div>
  );
}
