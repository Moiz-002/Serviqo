'use client';

// Voice-assisted registration for workers with limited literacy.
//
// A guided conversation, Urdu first: each question is spoken aloud and shown
// in large text; the worker taps one big button and answers by voice. The
// recording stops by itself shortly after they stop speaking. The answer is
// read back ("You said: Rawalpindi. Is that right?") and confirmed by voice
// or with large ✓ / ✗ buttons. After two misses the worker can type instead.
//
// The caller supplies the questions; each one says which field the backend
// should extract (name, phone, code, category, skills, city, experience),
// how to read the result back, and what to do with it.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Keyboard, Loader2, Mic, RotateCcw, SkipForward, Square, Volume2, X } from 'lucide-react';
import * as api from '@/lib/api';
import { speak, stopSpeech, useSpeechState } from '@/lib/speech';
import Sheet from '@/components/ui/Sheet';

const RECORDING_TYPES = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
const MAX_RECORDING_MS = 20_000;
const SILENCE_AFTER_SPEECH_MS = 1_400;
const NO_SPEECH_TIMEOUT_MS = 7_000;

const UI = {
  ur: {
    title: 'آواز سے رجسٹریشن',
    subtitle: 'سوال سنیں، بٹن دبائیں اور بولیں۔',
    tapToAnswer: 'بٹن دبا کر جواب بولیں',
    listening: 'سن رہے ہیں… بولیں',
    thinking: 'سمجھ رہے ہیں…',
    isRight: 'کیا یہ درست ہے؟',
    yes: 'جی ہاں، درست',
    no: 'نہیں، دوبارہ',
    sayYesNo: 'یا بول کر بتائیں: "جی ہاں" یا "نہیں"',
    youSaid: 'آپ نے کہا',
    notUnderstood: 'معاف کیجیے، سمجھ نہیں آیا۔ دوبارہ بولیں۔',
    typeInstead: 'لکھ کر بھریں',
    skip: 'چھوڑ دیں',
    replay: 'سوال دوبارہ سنیں',
    stop: 'روکیں',
    close: 'بند کریں',
    micBlocked: 'مائیک کی اجازت دیں، پھر دوبارہ کوشش کریں۔',
    noRecorder: 'اس براؤزر میں آواز ریکارڈ نہیں ہو سکتی۔ لکھ کر بھریں۔',
    busy: 'بہت زیادہ کوششیں۔ تھوڑی دیر بعد دوبارہ کوشش کریں۔',
    step: 'سوال {n} / {total}',
    done: 'شکریہ! آپ کے جوابات بھر دیے گئے ہیں۔',
  },
  en: {
    title: 'Register by voice',
    subtitle: 'Listen to the question, tap the button and speak.',
    tapToAnswer: 'Tap the button and say your answer',
    listening: 'Listening… speak now',
    thinking: 'Understanding…',
    isRight: 'Is this right?',
    yes: 'Yes, correct',
    no: 'No, try again',
    sayYesNo: 'Or say "yes" or "no"',
    youSaid: 'You said',
    notUnderstood: 'Sorry, I did not understand. Please say it again.',
    typeInstead: 'Type instead',
    skip: 'Skip',
    replay: 'Hear the question again',
    stop: 'Stop',
    close: 'Close',
    micBlocked: 'Allow microphone access, then try again.',
    noRecorder: 'This browser cannot record audio. Please type instead.',
    busy: 'Too many attempts. Please wait a moment and try again.',
    step: 'Question {n} of {total}',
    done: 'Thank you! Your answers have been filled in.',
  },
};

function pickRecordingType() {
  if (typeof MediaRecorder === 'undefined') return null;
  return RECORDING_TYPES.find((type) => MediaRecorder.isTypeSupported?.(type)) || '';
}

const extensionFor = (type) => (type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm');

/**
 * @param {object} props
 * @param {boolean} props.open
 * @param {() => void} props.onClose
 * @param {'ur'|'en'} props.language
 * @param {Array<{
 *   id: string, field: string, optional?: boolean, category?: string,
 *   prompt: {ur: string, en: string},
 *   readback: (result) => {ur: string, en: string},
 *   accept?: (result) => boolean,
 *   apply: (result) => void,
 * }>} props.questions
 * @param {(field: string) => void} [props.onTypeInstead]
 * @param {() => void} [props.onDone]
 */
export default function VoiceRegistrationGuide(props) {
  // Mounted only while open, so every opening starts fresh.
  if (!props.open) return null;
  return <GuideConversation {...props} />;
}

function GuideConversation({ open, onClose, language = 'ur', questions, onTypeInstead, onDone }) {
  const ui = UI[language] || UI.ur;
  const [index, setIndex] = useState(0);
  // ask | recording | thinking | confirm | done
  const [phase, setPhase] = useState('ask');
  const [result, setResult] = useState(null);
  const [misses, setMisses] = useState(0);
  const [error, setError] = useState('');
  const speech = useSpeechState();
  const speaking = speech.status !== 'idle' && String(speech.key || '').startsWith('guide:');
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timersRef = useRef([]);
  const audioCtxRef = useRef(null);
  const busyRef = useRef(false);
  const purposeRef = useRef('answer'); // answer | confirm

  const question = questions[index];

  const clearTimers = () => {
    timersRef.current.forEach((id) => { clearTimeout(id); clearInterval(id); });
    timersRef.current = [];
  };

  const stopAudio = useCallback(() => stopSpeech(), []);

  const releaseMic = useCallback(() => {
    clearTimers();
    try { if (recorderRef.current?.state === 'recording') recorderRef.current.stop(); } catch { /* ignore */ }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    audioCtxRef.current?.close?.().catch(() => {});
    audioCtxRef.current = null;
  }, []);

  // Speaks exactly `text`, once: the shared player (lib/speech) stops any other
  // clip first, ignores a repeat while this line is loading or playing, caches
  // clips, and falls back to the device voice when the server voice fails.
  const say = useCallback((text) => {
    if (!text) return;
    speak({ text, language, key: `guide:${language}:${text}`, fetchAudio: api.voiceRegSpeak }).catch(() => {});
  }, [language]);

  // Ask each new question aloud (after paint, outside the effect body).
  useEffect(() => {
    if (!question) return undefined;
    const timer = setTimeout(() => say(question.prompt[language] || question.prompt.ur), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  // Release the microphone and stop speech when closed.
  useEffect(() => () => { releaseMic(); stopAudio(); }, [releaseMic, stopAudio]);

  const next = () => {
    setResult(null);
    setMisses(0);
    setError('');
    if (index + 1 >= questions.length) {
      setPhase('done');
      say(ui.done);
      onDone?.();
      return;
    }
    setPhase('ask');
    setIndex((i) => i + 1);
  };

  const handleTranscript = async (transcript) => {
    const purpose = purposeRef.current;
    if (purpose === 'confirm') {
      const data = await api.voiceRegExtract({ field: 'confirm', transcript, language });
      if (data.value === true) { acceptLatest(); return; }
      if (data.value === false) { retry(); return; }
      setPhase('confirm');
      say(`${ui.isRight} ${ui.sayYesNo}`);
      return;
    }
    const data = await api.voiceRegExtract({ field: question.field, transcript, language, category: question.category });
    const understood = data.understood && (question.accept ? question.accept(data) : true);
    if (!understood) {
      setMisses((m) => m + 1);
      setPhase('ask');
      setError(ui.notUnderstood);
      say(ui.notUnderstood);
      return;
    }
    setResult(data);
    setPhase('confirm');
    const line = question.readback(data);
    say(`${ui.youSaid}: ${line[language] || line.ur}۔ ${ui.isRight}`);
  };

  const transcribe = async (blob, type) => {
    setPhase('thinking');
    try {
      const form = new FormData();
      form.append('audio', blob, `answer.${extensionFor(type)}`);
      form.append('language', language);
      const { text } = await api.voiceRegTranscribe(form);
      if (!text?.trim()) {
        setPhase(purposeRef.current === 'confirm' ? 'confirm' : 'ask');
        setMisses((m) => m + 1);
        setError(ui.notUnderstood);
        say(ui.notUnderstood);
        return;
      }
      await handleTranscript(text);
    } catch (err) {
      setPhase(purposeRef.current === 'confirm' ? 'confirm' : 'ask');
      setError(err?.status === 429 ? ui.busy : (err?.message || ui.notUnderstood));
    } finally {
      busyRef.current = false;
    }
  };

  // Stops after the speaker goes quiet, or if they never start speaking.
  const watchForSilence = (stream, recorder) => {
    const Ctx = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
    if (!Ctx) return;
    const ctx = new Ctx();
    audioCtxRef.current = ctx;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    let heardSpeech = false;
    let quietSince = Date.now();
    const started = Date.now();
    const poll = setInterval(() => {
      if (recorder.state !== 'recording') { clearInterval(poll); return; }
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (let i = 0; i < samples.length; i += 1) {
        const v = (samples[i] - 128) / 128;
        sum += v * v;
      }
      const loud = Math.sqrt(sum / samples.length) > 0.04;
      const now = Date.now();
      if (loud) { heardSpeech = true; quietSince = now; }
      if ((heardSpeech && now - quietSince > SILENCE_AFTER_SPEECH_MS)
        || (!heardSpeech && now - started > NO_SPEECH_TIMEOUT_MS)) {
        recorder.stop();
      }
    }, 120);
    timersRef.current.push(poll);
  };

  const listen = async (purpose = 'answer') => {
    if (busyRef.current || recorderRef.current?.state === 'recording') return;
    busyRef.current = true;
    purposeRef.current = purpose;
    setError('');
    stopAudio();
    const type = pickRecordingType();
    if (type === null || !navigator.mediaDevices?.getUserMedia) {
      setError(ui.noRecorder);
      busyRef.current = false;
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32_000 } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = () => {
        const mimeType = recorder.mimeType || type || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        releaseMic();
        if (blob.size > 1000) transcribe(blob, mimeType);
        else {
          busyRef.current = false;
          setPhase(purpose === 'confirm' ? 'confirm' : 'ask');
          setError(ui.notUnderstood);
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setPhase('recording');
      timersRef.current.push(setTimeout(() => recorder.state === 'recording' && recorder.stop(), MAX_RECORDING_MS));
      watchForSilence(stream, recorder);
    } catch {
      busyRef.current = false;
      setError(ui.micBlocked);
      setPhase(purpose === 'confirm' ? 'confirm' : 'ask');
    }
  };

  const stopListening = () => {
    try { if (recorderRef.current?.state === 'recording') recorderRef.current.stop(); } catch { /* ignore */ }
  };

  function retry() {
    setResult(null);
    setPhase('ask');
    say(question.prompt[language] || question.prompt.ur);
  }

  // Voice confirmation runs in an older render's closure: read the latest result.
  const resultRef = useRef(result);
  useEffect(() => { resultRef.current = result; }, [result]);
  function acceptLatest() {
    if (!resultRef.current) return;
    question.apply(resultRef.current);
    next();
  }

  const typeInstead = () => {
    releaseMic();
    stopAudio();
    onTypeInstead?.(question?.field);
    onClose();
  };

  const close = () => {
    releaseMic();
    stopAudio();
    onClose();
  };

  const promptText = question ? (question.prompt[language] || question.prompt.ur) : '';
  const readback = result && question ? question.readback(result) : null;

  return (
    <Sheet open={open} onClose={close} title={ui.title} subtitle={ui.subtitle}>
      <div dir={language === 'ur' ? 'rtl' : 'ltr'} lang={language} className="space-y-5">
        {phase !== 'done' && question && (
          <>
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-bold text-green-800">
                {ui.step.replace('{n}', String(index + 1)).replace('{total}', String(questions.length))}
              </p>
              <div className="flex gap-1" aria-hidden="true">
                {questions.map((q, i) => (
                  <span key={q.id} className={`h-2 w-6 rounded-full ${i < index ? 'bg-green-800' : i === index ? 'bg-green-500' : 'bg-neutral-200'}`} />
                ))}
              </div>
            </div>

            <div className="rounded-3xl bg-green-50 p-5">
              <p className={`${language === 'ur' ? 'text-2xl leading-[2.2]' : 'text-xl leading-relaxed'} font-bold text-neutral-900`} aria-live="polite">
                {promptText}
              </p>
              <button
                type="button"
                onClick={() => say(promptText)}
                className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full px-3 text-sm font-bold text-green-800 hover:bg-green-100"
              >
                <Volume2 className={`h-5 w-5 ${speaking ? 'animate-pulse' : ''}`} aria-hidden="true" /> {ui.replay}
              </button>
            </div>

            {phase === 'confirm' && readback ? (
              <div className="space-y-4">
                <div className="rounded-3xl border-2 border-green-800 p-5 text-center">
                  <p className="text-sm font-semibold text-neutral-600">{ui.youSaid}</p>
                  <p className="mt-1 text-2xl font-black text-neutral-900" dir="auto">{readback[language] || readback.ur}</p>
                  <p className="mt-2 font-bold text-neutral-700">{ui.isRight}</p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={acceptLatest}
                    className="flex min-h-16 items-center justify-center gap-2 rounded-2xl bg-green-800 px-4 text-lg font-bold text-white hover:bg-green-900"
                  >
                    <Check className="h-6 w-6" aria-hidden="true" /> {ui.yes}
                  </button>
                  <button
                    type="button"
                    onClick={retry}
                    className="flex min-h-16 items-center justify-center gap-2 rounded-2xl border-2 border-neutral-300 px-4 text-lg font-bold text-neutral-800 hover:bg-neutral-50"
                  >
                    <RotateCcw className="h-6 w-6" aria-hidden="true" /> {ui.no}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => listen('confirm')}
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-neutral-50 text-sm font-bold text-green-800 hover:bg-green-50"
                >
                  <Mic className="h-5 w-5" aria-hidden="true" /> {ui.sayYesNo}
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 py-2">
                <button
                  type="button"
                  onClick={phase === 'recording' ? stopListening : () => listen('answer')}
                  disabled={phase === 'thinking'}
                  aria-pressed={phase === 'recording'}
                  aria-label={phase === 'recording' ? ui.stop : ui.tapToAnswer}
                  className={`relative flex h-28 w-28 items-center justify-center rounded-full text-white shadow-lg transition-transform active:scale-95 disabled:opacity-70 ${phase === 'recording' ? 'bg-red-600' : 'bg-green-800 hover:bg-green-900'}`}
                >
                  {phase === 'recording' && <span className="absolute inset-0 animate-ping rounded-full bg-red-500/40" aria-hidden="true" />}
                  {phase === 'thinking'
                    ? <Loader2 className="h-12 w-12 animate-spin" aria-hidden="true" />
                    : phase === 'recording'
                      ? <Square className="h-10 w-10" aria-hidden="true" />
                      : <Mic className="h-12 w-12" aria-hidden="true" />}
                </button>
                <p className="text-center text-lg font-bold text-neutral-800" role="status">
                  {phase === 'recording' ? ui.listening : phase === 'thinking' ? ui.thinking : ui.tapToAnswer}
                </p>
              </div>
            )}

            {error && (
              <p role="alert" className="rounded-2xl bg-red-50 p-3 text-center font-bold text-red-700">
                {error}
                {misses >= 2 && onTypeInstead && <span className="mt-1 block text-sm font-semibold">{ui.typeInstead} ↓</span>}
              </p>
            )}

            <div className="flex flex-wrap justify-center gap-2 border-t border-neutral-100 pt-4">
              {onTypeInstead && (
                <button type="button" onClick={typeInstead} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-neutral-300 px-4 text-sm font-bold text-neutral-700 hover:bg-neutral-50">
                  <Keyboard className="h-4 w-4" aria-hidden="true" /> {ui.typeInstead}
                </button>
              )}
              {question.optional && (
                <button type="button" onClick={next} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-neutral-300 px-4 text-sm font-bold text-neutral-700 hover:bg-neutral-50">
                  <SkipForward className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" /> {ui.skip}
                </button>
              )}
            </div>
          </>
        )}

        {phase === 'done' && (
          <div className="space-y-4 py-6 text-center">
            <span className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-green-100 text-green-800">
              <Check className="h-10 w-10" aria-hidden="true" />
            </span>
            <p className="text-xl font-bold text-neutral-900">{ui.done}</p>
            <button type="button" onClick={close} className="inline-flex min-h-12 items-center gap-2 rounded-full bg-green-800 px-6 font-bold text-white hover:bg-green-900">
              <X className="h-5 w-5" aria-hidden="true" /> {ui.close}
            </button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
