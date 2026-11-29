import { useMemo, useState } from "react";
import { HAN_FONT } from "../lib/fonts";
import { Zoom } from "./Zoom";
import { grade, isMistake, scoreChunk, scoreRun, WRONG_BELOW } from "../domain/grading";
import {
  isChinese,
  languageById,
  type ChunkResult,
  type LanguageId,
  type Mode,
  type Outcome,
} from "../domain/types";

interface Props {
  title: string;
  language: LanguageId;
  mode: Mode;
  chunks: string[];
  results: ChunkResult[];
  onMark: (index: number, outcome: Outcome | null) => void;
  onAgain: () => void;
  /**
   * Start a Run made only of the Chunks that were answered wrong or partly.
   *
   * Offered only when there are some, so it is never a button that does
   * nothing.
   */
  onDrillMistakes: () => void;
  onSetup: () => void;
  /** Open the list of past Runs and what still needs practice. */
  onHistory: () => void;
}

const OUTCOMES: { id: Outcome; label: string }[] = [
  { id: "correct", label: "✓ all" },
  { id: "partial", label: "~ some" },
  { id: "wrong", label: "✗ wrong" },
];

/**
 * The end of a Run: every Reference appears at once, beside what was typed and
 * a self-mark for what was written on paper. The score is the mean of the two,
 * so it keeps changing while marking is still in progress.
 *
 * A typed Chunk can be marked too. That is an override of the automatic
 * figure, not a second opinion on it, and it is offered behind a button
 * rather than shown always: the machine's grade is right most of the time.
 *
 * The Chunks that were not right can be practised again straight away, as a
 * Run made of only those, without going back through Setup.
 */
export function Results({
  title,
  language,
  mode,
  chunks,
  results,
  onMark,
  onAgain,
  onDrillMistakes,
  onSetup,
  onHistory,
}: Props) {
  /** The typed Chunks whose mark row the person has asked to see. */
  const [marking, setMarking] = useState<ReadonlySet<number>>(new Set());
  /** The Chunk being read in the large zoom, by its index, or null. */
  const [zoom, setZoom] = useState<number | null>(null);
  /**
   * Graded once per change, not once per score and once per diff.
   *
   * The diff and the score both come out of the same character walk, and every
   * mark rewrites the whole list — so computing them separately walked each Chunk
   * twice for every button press.
   */
  const graded = useMemo(
    () =>
      chunks.map((chunk, i) => {
        const r = results[i];
        const transcript = r?.transcript ?? "";
        if (!transcript.trim()) {
          // Nothing typed: the score is the self-mark, and there is no diff.
          return { typed: false, score: scoreChunk(chunk, "", r?.outcome ?? null), parts: null };
        }
        const g = grade(chunk, transcript);
        // A mark on a typed Chunk is a deliberate correction, so the score
        // has to take it rather than the character comparison.
        return {
          typed: true,
          score: scoreChunk(chunk, transcript, r?.outcome ?? null),
          parts: g.parts,
        };
      }),
    [chunks, results],
  );

  const overall = scoreRun(graded.map((g) => g.score));
  const marked = graded.filter((g) => g.typed || g.score !== null).length;
  // Counted from the grades already worked out, so the filter cannot disagree
  // with the red percentages beside it.
  const missed = graded.filter((g) => isMistake(g.score)).length;

  return (
    <div className="pad stack res">
      <header>
        <div
          className="big"
          style={{ color: (overall ?? 0) < WRONG_BELOW ? "var(--bad)" : "var(--ok)" }}
        >
          {overall === null ? "—" : `${Math.round(overall * 100)}%`}
        </div>
        <h2 style={{ marginTop: 10 }}>Run complete</h2>
        <p className="note">
          {title} · {languageById(language).label} · {mode} · {marked}/{chunks.length} marked
        </p>
      </header>

      {marked === 0 && (
        // Nothing was answered, so there is no record of this Run to keep.
        <p className="note">Nothing marked, so this run is not kept. Mark an answer to keep it.</p>
      )}

      <div>
        {chunks.map((chunk, i) => {
          const g = graded[i] ?? { typed: false, score: null, parts: null };
          const r = results[i];
          const outcome = r?.outcome ?? null;
          // A typed Chunk is graded automatically, so its marks stay folded
          // away until asked for — or until one has been set and must show.
          const showMarks = !g.typed || outcome !== null || marking.has(i);
          return (
            <div className="res-item" key={i}>
              <p className="note" style={{ marginBottom: 6 }}>
                {i + 1} · {g.typed ? `${Math.round((g.score ?? 0) * 100)}% typed` : "on paper"}
                {g.typed && outcome !== null && " · marked by you"}
              </p>
              <p
                className="ref"
                role="button"
                tabIndex={0}
                aria-label={`Zoom this line: ${chunk}`}
                title="Click to zoom"
                onClick={() => setZoom(i)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setZoom(i);
                  }
                }}
                style={isChinese(language) ? { fontFamily: HAN_FONT } : undefined}
              >
                {g.parts
                  ? g.parts.map((part, k) => (
                      <span key={k} className={`tok ${part.kind}`}>
                        {part.char}
                      </span>
                    ))
                  : chunk}
              </p>
              {g.typed && !showMarks && (
                <div className="mark-row">
                  <button
                    className="mini"
                    onClick={() => setMarking((open) => new Set(open).add(i))}
                  >
                    Mark it yourself
                  </button>
                </div>
              )}
              {showMarks && (
                <div className="mark-row">
                  {g.typed && <span className="note">Your mark:</span>}
                  {OUTCOMES.map((o) => (
                    <button
                      key={o.id}
                      // The mark is the answer, so its state has to be readable
                      // without seeing which button is lit.
                      aria-pressed={outcome === o.id}
                      className={`mark ${outcome === o.id ? "on" : ""}`}
                      onClick={() => onMark(i, outcome === o.id ? null : o.id)}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {missed > 0 && (
        <button className="btn" onClick={onDrillMistakes}>
          Practise the {missed === 1 ? "one" : missed} you missed
        </button>
      )}
      <button className="btn" onClick={onAgain}>
        Run it again
      </button>
      <button className="btn" onClick={onHistory}>
        Your progress
      </button>
      <button className="btn primary" onClick={onSetup}>
        New dictation
      </button>

      {zoom !== null && chunks[zoom] !== undefined && (
        <Zoom text={chunks[zoom]} language={language} onClose={() => setZoom(null)} />
      )}
    </div>
  );
}
