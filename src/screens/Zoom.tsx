import { useEffect, useRef } from "react";
import { HAN_FONT } from "../lib/fonts";
import { isChinese, type LanguageId } from "../domain/types";

interface Props {
  /** The dictation content to show large. */
  text: string;
  language: LanguageId;
  onClose: () => void;
}

/** Smallest and largest the zoom will try, in pixels. */
const MIN_FONT = 14;
const MAX_FONT = 400;

/**
 * A large, near-full-screen view of one piece of dictation content.
 *
 * A dialog, like Share and Voice Commands, so it takes the whole screen and
 * gives the text room to be read at a size the list rows cannot. The text is
 * grown to the largest size that still fits the screen without scrolling, and
 * shrinks again when the window does. Tapping anywhere or pressing Esc closes.
 */
export function Zoom({ text, language, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const textRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    // showModal brings focus containment, Esc and an inert background with it.
    // A browser without it gets a plain panel rather than an exception.
    if (typeof el.showModal === "function") el.showModal();
    else el.setAttribute("open", "");
  }, []);

  useEffect(() => {
    const box = textRef.current;
    if (!box) return;

    function fit() {
      // No layout yet (a test, or before the dialog is shown): leave the CSS size.
      if (box.clientWidth <= 0 || box.clientHeight <= 0) return;
      let low = MIN_FONT;
      let high = MAX_FONT;
      // Largest size whose content still fits the box, found by bisection.
      for (let i = 0; i < 24; i++) {
        const mid = (low + high) / 2;
        box.style.fontSize = `${mid}px`;
        const fits = box.scrollHeight <= box.clientHeight && box.scrollWidth <= box.clientWidth;
        if (fits) low = mid;
        else high = mid;
      }
      box.style.fontSize = `${Math.floor(low)}px`;
    }

    fit();
    const observer = new ResizeObserver(fit);
    if (dialog.current) observer.observe(dialog.current);
    return () => observer.disconnect();
  }, [text]);

  return (
    <dialog
      className="zoom"
      aria-label="Zoomed dictation"
      ref={dialog}
      onCancel={onClose}
      onClick={onClose}
    >
      <p
        ref={textRef}
        className="zoom-text"
        style={isChinese(language) ? { fontFamily: HAN_FONT } : undefined}
      >
        {text}
      </p>
    </dialog>
  );
}