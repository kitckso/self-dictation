import { useEffect, useMemo, useRef, useState } from "react";
import { draftTitle, findCollectionByTitle, planCollectionSave } from "../domain/collections";
import { formatText, toChunks } from "../domain/chunking";
import {
  LANGUAGES,
  isChinese,
  languageById,
  type LanguageId,
  type Mode,
  type SetupFill,
  type StartInput,
} from "../domain/types";
import { isSupported, webSpeech } from "../tts";
import type { VoiceOption } from "../tts";
import { deleteCollection, listCollections, saveCollection } from "../storage/db";
import { newId } from "../lib/id";
import { readPinyin, storePinyin } from "../lib/pinyinPref";
import { HAN_FONT } from "../lib/fonts";
import type { Collection } from "../domain/types";
import { voiceTrainer } from "../voice";
import { totalSamples, type VoiceProfile } from "../voice/profile";
import type { VoiceTrainer } from "../voice/VoiceTrainer";
import { Share } from "./Share";
import { VoiceCommands } from "./VoiceCommands";

interface Props {
  onStart: (input: StartInput) => void;
  /** Open the list of past Runs and what still needs practice. */
  onHistory: () => void;
  voices: VoiceOption[];
  /** null = still loading. */
  canEnumerate: boolean | null;
  /** The material the screen starts with, from a Shared Link or a drill. */
  initial: SetupFill | null;
  /** The material arrived in a Shared Link, which is worth saying so. */
  fromLink: boolean;
  /** A dictation arrived in the link but could not be read. */
  shareBroken: boolean;
  /** A read or write failed, so the browser cannot keep anything. */
  onStorageFail: () => void;
  /** The voice commands changed, so the Run hint has to be told. */
  onVoiceCommandsChanged: () => void;
  /** The saved voice commands, if there are any. */
  voiceProfile: VoiceProfile | null;
  /** Whether a Run should listen for voice commands at all. */
  voiceControl: boolean;
  /** The switch on the card, so it is not buried inside the training dialog. */
  onVoiceControlChange: (enabled: boolean) => void;
}

const SAMPLES: Record<Mode, Record<LanguageId, string>> = {
  paragraph: {
    yue: "今日天氣唔錯。我打算去公園散步。不過好似會落雨。不如返屋企啦。",
    zh: "今天天氣不錯。我打算去公園散步。不過好像要下雨了。不如回家吧。",
    en: "The weather is unusually pleasant this morning.\nI had planned to walk along the harbour after lunch.",
  },
  vocab: {
    yue: "圖書館\n醫院\n機場\n銀行",
    zh: "圖書館\n醫院\n機場\n銀行",
    en: "library\nhospital\nairport",
  },
};

/**
 * Whether the device reports any Voice for a Language.
 *
 * Android Chrome reports language codes rather than installed voices, so a
 * positive result there is optimistic — it means the browser *might* be able
 * to speak it, not that it can.
 */
function hasVoiceFor(voices: VoiceOption[], id: LanguageId): boolean {
  const tags = languageById(id).tags.map((t) => t.toLowerCase());
  return voices.some((v) => {
    const lang = v.lang.toLowerCase().replace(/_/g, "-");
    return tags.some((tag) => lang.startsWith(tag) || lang.split("-")[0] === tag);
  });
}

export function Setup({
  onStart,
  onHistory,
  voices,
  canEnumerate,
  initial,
  fromLink,
  shareBroken,
  onStorageFail,
  onVoiceCommandsChanged,
  voiceProfile,
  voiceControl,
  onVoiceControlChange,
}: Props) {
  const [language, setLanguage] = useState<LanguageId>(initial?.language ?? "zh");
  /** Whether a Mandarin Run shows Pinyin under each Chunk. Mandarin only. */
  const [showPinyin, setShowPinyin] = useState(readPinyin);
  const [mode, setMode] = useState<Mode>(initial?.mode ?? "paragraph");
  const [title, setTitle] = useState(initial?.title ?? "");
  const [text, setText] = useState(initial?.text ?? "");
  const [collections, setCollections] = useState<Collection[]>([]);
  const [testState, setTestState] = useState<"idle" | "speaking" | "ok" | "cut" | "failed">("idle");
  const [sharing, setSharing] = useState(false);
  /** Whether the dialog for teaching the app the person's own commands is open. */
  const [voiceOpen, setVoiceOpen] = useState(false);
  /** Why that dialog could not be opened, if it could not. */
  const [voiceError, setVoiceError] = useState<string | null>(null);
  /**
   * The seam behind that dialog, once it has been fetched.
   *
   * It is only made when the dialog is wanted: it is the code that loads the
   * speech model, and most people never teach the app their own words.
   */
  const [trainer, setTrainer] = useState<VoiceTrainer | null>(null);
  /**
   * Which voice test is current.
   *
   * Changing the Language makes an older test stale: its promise can still
   * settle, and it must not answer for the voice now being tried. Every new
   * test bumps this, and a result from an older one is dropped.
   */
  const testGen = useRef(0);

  useEffect(() => {
    // An unreadable store is worth saying out loud rather than showing an empty
    // list that looks like "you have not saved anything yet".
    void listCollections().then(setCollections).catch(onStorageFail);
  }, [onStorageFail]);

  /**
   * Open the dialog, fetching what is behind it.
   *
   * The seam is made here rather than in the dialog so that the code behind
   * it stays out of the app until somebody asks for it.
   */
  async function openVoice() {
    setVoiceError(null);
    setVoiceOpen(true);
    try {
      setTrainer(await voiceTrainer());
    } catch (error) {
      console.error("Voice commands could not be opened", error);
      setVoiceOpen(false);
      // Closing the dialog and saying nothing leaves the person looking at an
      // unchanged screen, as if their tap had been ignored.
      setVoiceError("Voice commands could not be opened on this device. Try again.");
    }
  }

  function testVoice() {
    if (testState === "speaking") return;
    const gen = ++testGen.current;
    setTestState("speaking");
    const sample =
      language === "en"
        ? "Testing one, two, three."
        : language === "zh"
          ? "今天天氣不錯。"
          : "今日天氣唔錯。";
    void webSpeech
      .speak(sample, {
        lang: languageById(language).tags[0] ?? "en",
        onError: () => {
          if (gen === testGen.current) setTestState("failed");
        },
      })
      .then((result) => {
        if (gen !== testGen.current) return;
        // The browser can stop speaking without saying so — Chrome does it
        // silently at around fifteen seconds — or refuse altogether. "Finished
        // playing." for a voice that never got going would be a lie.
        setTestState(result === "finished" ? "ok" : result === "failed" ? "failed" : "cut");
      });
  }

  const hasVoice = useMemo(() => hasVoiceFor(voices, language), [language, voices]);

  const chunks = useMemo(() => toChunks(text, mode), [text, mode]);
  const canStart = chunks.length > 0;
  /** Stable identity, so the Share panel does not re-encode on every keystroke. */
  const shareable = useMemo(() => ({ language, mode, title, text }), [language, mode, title, text]);

  const saved = useMemo(
    () => findCollectionByTitle(collections, draftTitle(title, mode)),
    [collections, title, mode],
  );

  /**
   * What the voice-command card says.
   *
   * It has to be honest about all three states: nobody has trained anything,
   * there are commands and they are in use, and there are commands but they
   * are switched off. The last one is the one that would otherwise look like
   * the feature had quietly stopped working.
   */
  const trainedSamples = voiceProfile
    ? totalSamples(voiceProfile.counts, voiceProfile.noise ?? 0)
    : 0;
  const voiceTitle = voiceProfile
    ? `“${voiceProfile.phrases.next}” and “${voiceProfile.phrases.repeat}”`
    : "The built-in English words";
  const voiceChip = !voiceProfile
    ? "English"
    : voiceProfile.enabled
      ? "Your words"
      : "Switched off";
  const voiceChipClass = !voiceProfile ? "chip" : voiceProfile.enabled ? "chip on" : "chip off";
  const voiceDetail = !voiceControl
    ? "A Run will not listen for voice commands. The buttons still work."
    : !voiceProfile
      ? "A Run hears “go”, “yes” and “no” out loud. Teach it your own words in any language — it learns them on this device, and the audio is never kept."
      : voiceProfile.enabled
        ? `Trained on ${trainedSamples} samples. A Run hears these instead of “go”, “yes” and “no”.`
        : `Trained on ${trainedSamples} samples, but switched off — a Run still hears “go”, “yes” and “no”.`;

  async function save() {
    if (!canStart) return;
    // Same title means same Collection: drilling a sample again refreshes the
    // saved material instead of piling up identical rows.
    const c = planCollectionSave(collections, { title, language, mode, text }, Date.now(), newId);
    // Persistence is a convenience, never a precondition — a failed write
    // (private mode, quota, insecure context) must not stop the dictation.
    let stored = true;
    try {
      await saveCollection(c);
      setCollections(await listCollections());
    } catch {
      stored = false;
      onStorageFail();
    }
    onStart({ title: c.title, language, mode, text, collectionId: stored ? c.id : null });
  }

  return (
    <div className="pad stack setup-page">
      <header className="su-head">
        <h1>Self dictation</h1>
        <button className="rowbtn" onClick={onHistory}>
          Your progress
        </button>
      </header>

      {fromLink && (
        <p className="note good">
          Opened from a shared link. Check that this device has the voice for it, then start.
        </p>
      )}
      {shareBroken && (
        <p className="note bad">
          A dictation arrived in this link, but it could not be read — this browser may be too old
          to unpack it. Ask whoever sent it for the text instead.
        </p>
      )}

      <section>
        <p className="lbl">1 · Language</p>
        <div className="seg col">
          {LANGUAGES.map((l) => (
            <button
              key={l.id}
              aria-pressed={language === l.id}
              onClick={() => {
                setLanguage(l.id);
                // Any test still in flight belonged to the old Language.
                testGen.current += 1;
                setTestState("idle");
              }}
            >
              <span>
                <b>{l.label}</b>
                <i>
                  {canEnumerate === false
                    ? "cannot tell — try it"
                    : hasVoiceFor(voices, l.id)
                      ? "voice found"
                      : "no voice found"}
                </i>
              </span>
            </button>
          ))}
        </div>

        {language === "zh" && (
          <label className="roman-toggle">
            <input
              type="checkbox"
              checked={showPinyin}
              onChange={(event) => {
                setShowPinyin(event.currentTarget.checked);
                storePinyin(event.currentTarget.checked);
              }}
            />
            <span>Show pinyin under each chunk while dictating</span>
          </label>
        )}

        <div className="voice-test">
          <button className="btn" onClick={testVoice} disabled={testState === "speaking"}>
            {testState === "speaking" ? "Playing…" : "Test this voice"}
          </button>
          {testState === "ok" && <span className="note good">Finished playing.</span>}
          {testState === "cut" && (
            <span className="note bad">
              The browser stopped before it had finished. That usually means the voice is listed but
              not really installed — check the language pack, and try again.
            </span>
          )}
          {testState === "failed" && (
            <span className="note bad">
              The browser refused to speak. On Android, install the language pack in Settings →
              System → Languages, or set Google Speech Services → Text-to-speech output.
            </span>
          )}
        </div>

        {!isSupported() && <p className="note bad">This browser has no speech support at all.</p>}

        {canEnumerate === false && isSupported() && (
          <p className="note">
            This browser does not expose its voice list, so availability cannot be checked up front
            — Android usually behaves this way. Try the voice above; the app will still work if your
            device has the language installed.
          </p>
        )}

        {canEnumerate === true && !hasVoice && (
          <p className="note bad">
            No {languageById(language).label} voice is installed on this device — speech will fall
            back to another language. You may need to add{" "}
            {languageById(language).requires ?? "a matching voice"}.
          </p>
        )}
      </section>

      <section>
        <p className="lbl">2 · Mode</p>
        <div className="seg">
          <button aria-pressed={mode === "paragraph"} onClick={() => setMode("paragraph")}>
            Paragraph
          </button>
          <button aria-pressed={mode === "vocab"} onClick={() => setMode("vocab")}>
            Vocabulary
          </button>
        </div>
        <p className="note" style={{ marginTop: 8 }}>
          {mode === "paragraph"
            ? "Split into sentences and spoken one at a time."
            : "One item per line. Each is spoken on its own."}
        </p>
      </section>

      <section>
        <p className="lbl">3 · Content</p>
        <textarea
          className="box"
          style={isChinese(language) ? { fontFamily: HAN_FONT } : undefined}
          rows={5}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={mode === "vocab" ? "圖書館\n醫院\n機場" : "Paste a passage…"}
        />
        <div className="row-inline">
          <input
            className="box"
            placeholder="title (optional)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <button
            className="rowbtn"
            disabled={!text.trim()}
            onClick={() => setText(formatText(text, language, mode))}
            title={
              mode === "paragraph"
                ? language === "en"
                  ? "Trim spaces, split sentences, one chunk per line"
                  : "Keep only Chinese characters and punctuation, one chunk per line"
                : language === "en"
                  ? "Trim spaces and drop blank lines"
                  : "Keep only Chinese characters and punctuation"
            }
          >
            format
          </button>
          <button className="rowbtn" onClick={() => setText(SAMPLES[mode][language])}>
            load sample
          </button>
        </div>
        <p className="note" style={{ marginTop: 8 }}>
          {canStart
            ? `${chunks.length} chunk${chunks.length === 1 ? "" : "s"} ready.`
            : "Add content above, or tap “load sample”."}
        </p>
      </section>

      {collections.length > 0 && (
        <section>
          <p className="lbl">Saved in this browser</p>
          <div className="saved">
            {collections.map((c) => (
              <div className="saved-row" key={c.id}>
                <span className="chip">{languageById(c.language).label}</span>
                <span className="nm">{c.title}</span>
                <button
                  className="rowbtn"
                  onClick={() => {
                    setLanguage(c.language);
                    setMode(c.mode);
                    setTitle(c.title);
                    setText(c.text);
                  }}
                >
                  load
                </button>
                <button
                  className="rowbtn"
                  aria-label={`Delete ${c.title}`}
                  onClick={() =>
                    void deleteCollection(c.id)
                      .then(() => listCollections().then(setCollections))
                      .catch(onStorageFail)
                  }
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <p className="lbl">Voice commands</p>
        <div className="voice-card">
          <div className="voice-card-head">
            <span className="nm">{voiceTitle}</span>
            <span className={voiceChipClass}>{voiceChip}</span>
          </div>
          <p className="note">{voiceDetail}</p>
          <label className="voice-check">
            <input
              type="checkbox"
              checked={voiceControl}
              onChange={(event) => onVoiceControlChange(event.currentTarget.checked)}
            />
            <span>Listen for voice commands during a Run</span>
          </label>
          {voiceError && <p className="note bad">{voiceError}</p>}
          <div className="voice-card-actions">
            <button className="rowbtn" onClick={() => void openVoice()}>
              {voiceProfile ? "Change the words" : "Teach it your own words"}
            </button>
          </div>
        </div>
      </section>

      {canStart && sharing && <Share setup={shareable} onClose={() => setSharing(false)} />}

      {voiceOpen && trainer && (
        <VoiceCommands
          trainer={trainer}
          onClose={() => setVoiceOpen(false)}
          onChanged={onVoiceCommandsChanged}
        />
      )}

      {/*
        The actions are pinned to the bottom of the window. Loading a sample or
        a drill reveals the Share button, and it must not push the Start button
        out of reach: everything that comes and goes sits above it, so the Start
        button keeps the same place on screen no matter what is in the form.
      */}
      <div className="setup-foot">
        {canStart && (
          <p className="note" style={{ textAlign: "center" }}>
            {saved
              ? `Updates the saved collection “${saved.title}”.`
              : "Saves to this browser so you can drill it again."}
          </p>
        )}
        {canStart && (
          <button className="btn" onClick={() => setSharing((open) => !open)}>
            {sharing ? "Hide the link" : "Share a link"}
          </button>
        )}
        <button className="btn primary" disabled={!canStart} onClick={() => void save()}>
          Start dictation
        </button>
      </div>
    </div>
  );
}
