import { grade, isMistake, scoreChunk, scoreRun, WRONG_BELOW } from "./grading";
import type { LanguageId, Mode, Outcome, Run } from "./types";

/**
 * What is known about how a person has done on a piece of material, across
 * every Run so far.
 *
 * A Weakness is a property of the material rather than of a Run, so it outlives
 * the Run that revealed it. That is what makes it worth coming back to.
 */

/** How one Chunk was answered. */
export type Answer = "right" | "wrong" | "partial" | "none";

/** One piece of material, and how it has gone. */
export interface ItemProgress {
  /** The Reference for the material. */
  text: string;
  language: LanguageId;
  mode: Mode;
  /** How many times it has been answered. */
  answered: number;
  /** How many of those went right. */
  correct: number;
  /** How many were marked half-right, and so are not yet cleared. */
  partial: number;
  /** How many of those went wrong. */
  wrong: number;
  /**
   * Whether the most recent answer went wrong.
   *
   * Only a correct answer clears this. A partial one is half a right answer,
   * and skipping says nothing at all: either way the material is still hard.
   */
  lastWrong: boolean;
  /** When it was last practised. */
  lastSeen: number;
}

/** The material that went wrong, grouped by the Language it is written in. */
export interface WeaknessGroup {
  language: LanguageId;
  items: ItemProgress[];
}

/** How a Run went, without having to work it out again on screen. */
export interface RunSummary {
  run: Run;
  /** The mean score over the Chunks that were answered, or null if none was. */
  score: number | null;
  /** How many Chunks were answered. */
  answered: number;
}

/**
 * Material is identified by its Language and its text.
 *
 * The Language is part of the identity because the same characters mean
 * different things in Cantonese and Mandarin, and a Weakness in one is not a
 * Weakness in the other.
 *
 * The key is written as JSON rather than joined with a separator, so that no
 * choice of separator can be got wrong. A raw NUL byte would have done the
 * same job, but it made this file unreadable to git and to every tool that
 * assumes text.
 */
function keyOf(language: LanguageId, text: string): string {
  return JSON.stringify([language, text]);
}

/**
 * The identity of a piece of material: its Language and its text.
 *
 * Exposed so the screen that lists Weaknesses can name the one being removed
 * with the same key the progress is worked out under.
 */
export function itemKey(item: Pick<ItemProgress, "language" | "text">): string {
  return keyOf(item.language, item.text);
}

/**
 * How one Chunk was answered.
 *
 * A Transcript is graded; a Paper Answer is marked by the person. Both end up
 * as the same kind of answer, which is what lets a Weakness be worked out
 * across Runs made in either mode. A mark is the person's own word about their
 * answer, so it wins when both are present: on a typed Chunk a mark exists
 * only because they corrected the automatic grade on Results.
 */
export function classify(reference: string, transcript: string, outcome: Outcome | null): Answer {
  if (outcome === "correct") return "right";
  if (outcome === "wrong") return "wrong";
  if (outcome === "partial") return "partial";
  if (transcript.trim()) {
    return grade(reference, transcript).accuracy >= WRONG_BELOW ? "right" : "wrong";
  }
  return "none";
}

/**
 * Whether a Run has anything in it that was answered.
 *
 * A Chunk is answered when something was typed for it or it was marked on
 * paper. A Run where nothing was answered says nothing about how the person
 * did, so it is not kept: ending a dictation without marking any of it is a
 * decision to leave no record behind.
 */
export function hasAnswers(run: Run): boolean {
  return run.results.some((r) => r.transcript.trim() !== "" || r.outcome !== null);
}

/**
 * What every piece of material that has been practised has amounted to.
 *
 * The Runs are read oldest first, so the most recent answer is the one left at
 * the end of each record.
 */
export function itemProgress(runs: Run[]): ItemProgress[] {
  const byKey = new Map<string, ItemProgress>();

  for (const run of [...runs].sort((a, b) => a.startedAt - b.startedAt)) {
    for (let i = 0; i < run.chunks.length; i++) {
      const text = run.chunks[i];
      if (text === undefined) continue;

      const result = run.results[i];
      const answer = classify(text, result?.transcript ?? "", result?.outcome ?? null);
      const key = keyOf(run.language, text);

      const seen =
        byKey.get(key) ??
        ({
          text,
          language: run.language,
          mode: run.mode,
          answered: 0,
          correct: 0,
          partial: 0,
          wrong: 0,
          lastWrong: false,
          lastSeen: run.startedAt,
        } satisfies ItemProgress);

      if (answer !== "none") {
        seen.answered++;
        if (answer === "right") seen.correct++;
        else if (answer === "wrong") seen.wrong++;
        else seen.partial++;
        // Only a correct answer clears a Weakness. A partial one is half a
        // right answer: it says the material is still hard, which is what a
        // Weakness is for. Skipping leaves it exactly as it was.
        seen.lastWrong = answer !== "right";
      }
      seen.lastSeen = Math.max(seen.lastSeen, run.startedAt);

      byKey.set(key, seen);
    }
  }

  return [...byKey.values()];
}

/**
 * The material worth practising again: the ones whose most recent answer went
 * wrong, worst first.
 */
export function weaknesses(progress: ItemProgress[]): ItemProgress[] {
  return progress
    .filter((p) => p.lastWrong)
    .sort((a, b) => b.wrong - a.wrong || b.lastSeen - a.lastSeen);
}

/**
 * Weaknesses grouped by Language.
 *
 * A Run speaks one Language, so material in two Languages cannot be drilled in
 * the same Run and has to be offered separately.
 */
export function groupByLanguage(items: ItemProgress[]): WeaknessGroup[] {
  const groups = new Map<LanguageId, ItemProgress[]>();
  for (const item of items) {
    const list = groups.get(item.language) ?? [];
    list.push(item);
    groups.set(item.language, list);
  }
  return [...groups].map(([language, items]) => ({ language, items }));
}

/**
 * The material for a Run made of the given items, one per line.
 *
 * A Run speaks one Language, so the caller is expected to pass items that all
 * share one.
 */
export function drillText(items: ItemProgress[]): string {
  return items.map((i) => i.text).join("\n");
}

/** How many Weaknesses a random drill takes. */
export const RANDOM_DRILL_SIZE = 5;

/**
 * Up to `count` items, picked at random and without repeats.
 *
 * A Weakness drill over everything becomes a chore once there are dozens of
 * them, so a shorter random draw gives the same material without asking for
 * all of it every time. `random` is injectable so the draw can be tested.
 */
export function pickRandom<T>(items: T[], count: number, random: () => number = Math.random): T[] {
  const pool = [...items];
  const take = Math.max(0, Math.min(count, pool.length));

  // Fisher–Yates, stopping once enough have been moved to the front.
  for (let i = 0; i < take; i++) {
    const j = i + Math.floor(random() * (pool.length - i));
    const chosen = pool[i]!;
    pool[i] = pool[j]!;
    pool[j] = chosen;
  }

  return pool.slice(0, take);
}

/** How a Run went. */
export function summarise(run: Run): RunSummary {
  const scores = run.chunks.map((chunk, i) =>
    scoreChunk(chunk, run.results[i]?.transcript ?? "", run.results[i]?.outcome ?? null),
  );
  return {
    run,
    score: scoreRun(scores),
    answered: scores.filter((s) => s !== null).length,
  };
}

/**
 * The Chunks of a Run that are worth practising again straight away.
 *
 * Everything answered below the line Results colours red: a typed answer
 * Grading called wrong, or a Paper Answer marked partial or wrong. A Chunk
 * nobody attempted is left out — a blank line says nothing about what needs
 * practice — and so is one answered right.
 *
 * Weaknesses do the same job across Runs; this is the same idea for the Run
 * that has just ended, before it becomes a record.
 */
export function chunksToPractise(run: Pick<Run, "chunks" | "results">): string[] {
  return run.chunks.filter((chunk, i) => {
    const result = run.results[i];
    return isMistake(scoreChunk(chunk, result?.transcript ?? "", result?.outcome ?? null));
  });
}

/**
 * The material of a Run, as text that would be dictated the same way again.
 *
 * The Chunks are joined with newlines, which is what puts a Vocabulary Item
 * back on its own line and keeps a Passage's sentences apart.
 */
export function runText(run: Run): string {
  return run.chunks.join("\n");
}
