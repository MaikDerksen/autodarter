import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import * as Speech from 'expo-speech';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { REQUIRE_CALL_DEFAULT, requireCallText, voiceClipPath, voiceLabel, type MatchVoice } from '@shared';
import { getApiBase } from './api';

/**
 * Score caller: recorded calls of the match's voice pack where available, otherwise the standard
 * voice (native text-to-speech on iOS / Android, Web Speech API in the browser). Calls are queued,
 * so three quick darts are announced one after another. Every call ends up in a small log (what was
 * played, from which pack, or why the standard voice took over) - shown in the match.
 */
export function callerAvailable(): boolean {
  if (Platform.OS !== 'web') return true;
  return typeof window !== 'undefined' && ('speechSynthesis' in window || 'Audio' in window);
}

export interface Call {
  /** voice pack key, e.g. "score_180", "dart_T20", "big_fish" */
  key?: string;
  /** what the standard voice says when the pack has no recording for the key */
  text: string | null;
}

// ------------------------------------------------------------------ log

export type CallOutcome = 'clip' | 'standard' | 'fallback' | 'dropped' | 'error';

export interface CallLogEntry {
  id: number;
  at: number;
  /** what should have been said */
  label: string;
  outcome: CallOutcome;
  /** which pack / why the standard voice / what went wrong */
  detail: string;
}

const LOG_MAX = 40;
let logEntries: CallLogEntry[] = [];
let logSeq = 0;
const logListeners = new Set<() => void>();

function addLog(label: string, outcome: CallOutcome, detail: string) {
  logEntries = [{ id: ++logSeq, at: Date.now(), label, outcome, detail }, ...logEntries].slice(0, LOG_MAX);
  logListeners.forEach((l) => l());
}

/** The last calls, newest first. */
export function useCallerLog(): CallLogEntry[] {
  return useSyncExternalStore(
    (cb) => {
      logListeners.add(cb);
      return () => logListeners.delete(cb);
    },
    () => logEntries,
    () => logEntries,
  );
}

export function clearCallerLog() {
  logEntries = [];
  logListeners.forEach((l) => l());
}

// ------------------------------------------------------------------ queue

interface Item {
  url: string | null;
  text: string | null;
  label: string;
  /** where the call comes from (pack name) or why it is the standard voice */
  source: string;
}

const MAX_QUEUE = 6;
let queue: Item[] = [];
let running = false;
let audioModeSet = false;

function origin(): string {
  const base = getApiBase();
  if (base) return base;
  return typeof window !== 'undefined' && window.location ? window.location.origin : '';
}

/** URL of a recorded clip (null = not recorded in this pack). */
export function clipUrl(voice: MatchVoice | null | undefined, key: string | undefined): string | null {
  if (!voice || !key || !voice.keys.includes(key)) return null;
  return origin() + voiceClipPath(voice.packId, key, voice.version);
}

export function announce(voice: MatchVoice | null | undefined, ...calls: Call[]) {
  if (!callerAvailable()) return;
  for (const c of calls) {
    const url = clipUrl(voice, c.key);
    if (!url && !c.text) continue;
    const label = c.key ? voiceLabel(c.key) : (c.text ?? '');
    const source = url
      ? `Aufnahme aus „${voice!.name}“`
      : !voice
        ? 'Standardstimme (kein Stimmen-Paket)'
        : c.key
          ? `„${voice.name}“ hat dafür keine Aufnahme → Standardstimme`
          : 'Standardstimme';
    queue.push({ url, text: c.text, label, source });
  }
  // never lag far behind the game
  if (queue.length > MAX_QUEUE) {
    for (const dropped of queue.slice(0, queue.length - MAX_QUEUE)) addLog(dropped.label, 'dropped', 'zu viele Ansagen auf einmal – übersprungen');
    queue = queue.slice(-MAX_QUEUE);
  }
  void run();
}

/**
 * "{name}, you require {points}": a pack with a "you_require" recording speaks that part itself,
 * name and number come from the standard voice.
 */
export function requireCalls(voice: MatchVoice | null | undefined, template: string | null | undefined, name: string, points: number): Call[] {
  const t = template?.trim() || REQUIRE_CALL_DEFAULT;
  if (voice?.keys.includes('you_require')) {
    return [...(t.includes('{name}') ? [{ text: name }] : []), { key: 'you_require', text: 'you require' }, { text: String(points) }];
  }
  return [{ text: requireCallText(t, name, points) }];
}

/** Play a recorded clip once (preview in the voice pack editor). */
export function playClip(url: string) {
  queue.push({ url, text: null, label: 'Vorschau', source: 'Aufnahme' });
  void run();
}

/** Standard voice only (e.g. "Game on" when switching the caller on). */
export function say(text: string) {
  announce(null, { text });
}

async function run() {
  if (running) return;
  running = true;
  try {
    while (queue.length) {
      const item = queue.shift()!;
      if (item.url) {
        const r = await playUrl(item.url);
        if (r.ok) {
          addLog(item.label, 'clip', item.source);
          continue;
        }
        addLog(item.label, 'fallback', `${r.reason}${item.text ? ' → Standardstimme' : ''}`);
        if (!item.text) continue;
      }
      if (item.text) {
        const r = await speak(item.text);
        addLog(item.label, r.ok ? 'standard' : 'error', r.ok ? (item.url ? 'Standardstimme (Ersatz)' : item.source) : r.reason);
      }
    }
  } finally {
    running = false;
  }
}

function speak(text: string): Promise<{ ok: boolean; reason: string }> {
  if (Platform.OS === 'web' && (typeof window === 'undefined' || !('speechSynthesis' in window))) {
    return Promise.resolve({ ok: false, reason: 'Dieser Browser hat keine Sprachausgabe' });
  }
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok: boolean, reason = '') => {
      if (done) return;
      done = true;
      resolve({ ok, reason });
    };
    // some browsers never fire onDone – do not block the queue
    const timer = setTimeout(() => finish(true, 'ohne Rückmeldung'), 1500 + text.length * 120);
    try {
      Speech.speak(text, {
        language: 'en-GB',
        rate: 1,
        onDone: () => {
          clearTimeout(timer);
          finish(true);
        },
        onStopped: () => {
          clearTimeout(timer);
          finish(true);
        },
        onError: (e) => {
          clearTimeout(timer);
          finish(false, `Sprachausgabe-Fehler: ${e?.message ?? 'unbekannt'}`);
        },
      });
    } catch (e) {
      clearTimeout(timer);
      finish(false, `Sprachausgabe nicht möglich: ${(e as Error)?.message ?? e}`);
    }
  });
}

/** Plays a recorded call; not ok if it could not be played (the standard voice takes over). */
async function playUrl(url: string): Promise<{ ok: boolean; reason: string }> {
  try {
    if (!audioModeSet) {
      audioModeSet = true;
      await setAudioModeAsync({ playsInSilentMode: true }).catch(() => undefined);
    }
    const player = createAudioPlayer(url);
    return await new Promise((resolve) => {
      let started = false;
      let done = false;
      const finish = (ok: boolean, reason = '') => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        sub.remove();
        try {
          player.remove();
        } catch {
          // ignore
        }
        resolve({ ok, reason });
      };
      // clips are at most a few seconds long; a clip that never starts falls back to the standard voice
      const timer = setTimeout(
        () =>
          finish(
            started,
            started ? '' : Platform.OS === 'web' ? 'Aufnahme startete nicht (blockiert der Browser Ton? einmal auf die Seite tippen)' : 'Aufnahme startete nicht',
          ),
        9000,
      );
      const sub = player.addListener('playbackStatusUpdate', (status) => {
        if (status.playing) started = true;
        if (status.didJustFinish) finish(true);
      });
      player.play();
    });
  } catch (e) {
    return { ok: false, reason: `Aufnahme konnte nicht geladen werden (${(e as Error)?.message ?? e})` };
  }
}
