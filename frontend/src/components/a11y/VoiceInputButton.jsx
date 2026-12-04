'use client';

import { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Square } from 'lucide-react';
import * as api from '@/lib/api';
import { useLanguage } from '@/i18n/LanguageProvider';

const MAX_RECORDING_MS = 45_000;
const RECORDING_TYPES = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];

function pickRecordingType() {
  if (typeof MediaRecorder === 'undefined') return null;
  return RECORDING_TYPES.find((type) => MediaRecorder.isTypeSupported?.(type)) || '';
}

function extensionFor(type) {
  if (type.includes('mp4')) return 'm4a';
  if (type.includes('ogg')) return 'ogg';
  return 'webm';
}

/**
 * "Speak instead of typing" for any text field. Records up to 45 s, sends it
 * to the assistant's transcription endpoint in the current UI language and
 * hands the text back through onText. Requires a signed-in user.
 */
export default function VoiceInputButton({ onText, className = '' }) {
  const { t, locale } = useLanguage();
  const [status, setStatus] = useState('idle'); // idle | recording | transcribing
  const [error, setError] = useState('');
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);

  useEffect(() => () => {
    clearTimeout(timerRef.current);
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const transcribe = async (blob, type) => {
    setStatus('transcribing');
    try {
      const form = new FormData();
      form.append('audio', blob, `voice.${extensionFor(type)}`);
      form.append('language', locale);
      const result = await api.transcribeAssistantAudio(form);
      if (result?.text) onText(result.text.trim());
      else setError(t('common.nothingHeard'));
    } catch (err) {
      setError(err?.status === 401 ? t('common.voiceNeedsSignIn') : err?.message || t('common.nothingHeard'));
    } finally {
      setStatus('idle');
    }
  };

  const start = async () => {
    setError('');
    const type = pickRecordingType();
    if (type === null || !navigator.mediaDevices?.getUserMedia) {
      setError(t('common.noRecorder'));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32_000 } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        clearTimeout(timerRef.current);
        stream.getTracks().forEach((track) => track.stop());
        const mimeType = recorder.mimeType || type || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        if (blob.size > 1000) transcribe(blob, mimeType);
        else {
          setStatus('idle');
          setError(t('common.nothingHeard'));
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setStatus('recording');
      timerRef.current = setTimeout(() => recorder.state === 'recording' && recorder.stop(), MAX_RECORDING_MS);
    } catch {
      setError(t('common.micBlocked'));
    }
  };

  const stop = () => {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  };

  const recording = status === 'recording';
  const busy = status === 'transcribing';

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <button
        type="button"
        onClick={recording ? stop : start}
        disabled={busy}
        aria-pressed={recording}
        className={`inline-flex h-12 items-center justify-center gap-2 rounded-full px-5 text-base font-bold transition-colors duration-200 disabled:opacity-60 ${
          recording
            ? 'border-2 border-red-600 bg-red-600 text-white hover:bg-red-800'
            : 'border-2 border-neutral-300 bg-white text-green-800 hover:border-green-500 hover:bg-green-50'
        }`}
      >
        {busy ? (
          <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
        ) : recording ? (
          <Square aria-hidden="true" className="h-3.5 w-3.5 fill-current" />
        ) : (
          <Mic aria-hidden="true" className="h-4 w-4" />
        )}
        {recording ? t('common.stopRecording') : t('common.speak')}
      </button>
      <p aria-live="polite" className={`text-xs font-medium ${error ? 'text-error' : 'text-neutral-600'}`}>
        {error || (recording ? t('common.recording') : busy ? t('common.transcribing') : '')}
      </p>
    </div>
  );
}
