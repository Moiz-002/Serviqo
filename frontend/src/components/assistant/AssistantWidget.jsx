'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bot, Check, Loader2, Mic, MessageSquare, RotateCcw, Send, Square, Volume2, X } from 'lucide-react';
import * as api from '@/lib/api';
import { useLanguage } from '@/i18n/LanguageProvider';
import AutoText from '@/components/i18n/AutoText';

/** Open the assistant from anywhere: window.dispatchEvent(new Event(OPEN_ASSISTANT_EVENT)) */
export const OPEN_ASSISTANT_EVENT = 'serviqo:open-assistant';

const STORAGE_KEY = 'serviqo_assistant_conversation';
const MAX_RECORDING_MS = 45_000;
const RECORDING_TYPES = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];

const TEXT = {
  en: {
    title: 'Serviqo Assistant',
    launcher: 'Ask for help',
    intro: 'Ask me to find a service, prepare a job request, check your jobs or bids, or explain how Serviqo works.',
    placeholder: 'Ask Serviqo…',
    listen: 'Listen',
    confirmTitle: 'Review before submitting',
    confirm: 'Confirm',
    cancel: 'Cancel',
    tapToSpeak: 'Tap the microphone and speak. Tap again when you finish.',
    recording: 'Listening… tap stop when you finish.',
    transcribing: 'Transcribing…',
    start: 'Start speaking',
    stop: 'Stop',
    micBlocked: 'Microphone permission was denied or no microphone is available.',
    noRecorder: 'Voice recording is not supported in this browser. You can type instead.',
    nothingHeard: 'I did not catch that. Please try again.',
    newChat: 'New chat',
    sorry: 'Sorry, please try again.',
    bids: 'bids',
    open: 'Open',
    close: 'Close assistant',
    mode: 'Assistant mode',
    language: 'Assistant language',
    message: 'Your message',
    speak: 'Speak instead',
    send: 'Send',
    chatTab: 'Chat',
    voiceTab: 'Voice',
    fields: { title: 'Title', category: 'Category', city: 'City', area: 'Area', urgency: 'Urgency', budgetRange: 'Budget', description: 'Details' },
  },
  ur: {
    title: 'Serviqo اسسٹنٹ',
    launcher: 'مدد لیں',
    intro: 'سروس تلاش کرنے، کام کی درخواست تیار کرنے، اپنے کام یا بولیاں دیکھنے یا Serviqo سمجھنے کے لیے مجھ سے پوچھیں۔',
    placeholder: 'اپنا سوال لکھیں…',
    listen: 'سنیں',
    confirmTitle: 'جمع کرانے سے پہلے جائزہ لیں',
    confirm: 'تصدیق کریں',
    cancel: 'منسوخ',
    tapToSpeak: 'مائیک دبا کر بولیں، ختم ہونے پر دوبارہ دبائیں۔',
    recording: 'سن رہا ہوں… ختم ہونے پر اسٹاپ دبائیں۔',
    transcribing: 'آواز کو متن میں بدل رہا ہوں…',
    start: 'بولنا شروع کریں',
    stop: 'روکیں',
    micBlocked: 'مائیکروفون کی اجازت نہیں ملی یا مائیک دستیاب نہیں۔',
    noRecorder: 'اس براؤزر میں وائس ریکارڈنگ دستیاب نہیں، آپ لکھ سکتے ہیں۔',
    nothingHeard: 'آواز سمجھ نہیں آئی، دوبارہ کوشش کریں۔',
    newChat: 'نئی گفتگو',
    sorry: 'معذرت، دوبارہ کوشش کریں۔',
    bids: 'بولیاں',
    open: 'کھولیں',
    close: 'اسسٹنٹ بند کریں',
    mode: 'اسسٹنٹ کا طریقہ',
    language: 'اسسٹنٹ کی زبان',
    message: 'آپ کا پیغام',
    speak: 'بول کر پوچھیں',
    send: 'بھیجیں',
    chatTab: 'لکھ کر',
    voiceTab: 'آواز سے',
    fields: { title: 'عنوان', category: 'کیٹیگری', city: 'شہر', area: 'علاقہ', urgency: 'فوری ضرورت', budgetRange: 'بجٹ', description: 'تفصیل' },
  },
};

function readStoredConversation() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

function storeConversation(id) {
  try {
    if (id) window.localStorage.setItem(STORAGE_KEY, id);
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage can be unavailable (private mode); the chat still works.
  }
}

function jobHref(job, pathname) {
  if (!job?._id) return null;
  return pathname.startsWith('/customer') ? `/customer/job/${job._id}` : `/jobs/${job._id}`;
}

function pickRecordingType() {
  if (typeof MediaRecorder === 'undefined') return null;
  return RECORDING_TYPES.find((type) => MediaRecorder.isTypeSupported?.(type)) || '';
}

function extensionFor(type) {
  if (type.includes('mp4')) return 'm4a';
  if (type.includes('ogg')) return 'ogg';
  return 'webm';
}

export default function AssistantWidget({ raised = false }) {
  const { locale, tStatus, tCity, formatMoney } = useLanguage();
  const pathname = usePathname() || '';
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState('chat');
  // Follows the site language until the user picks one inside the assistant.
  const [chosenLanguage, setLanguage] = useState(null);
  const language = chosenLanguage || (locale === 'ur' ? 'ur' : 'en');
  const [text, setText] = useState('');
  const [messages, setMessages] = useState([]);
  const [conversationId, setConversationId] = useState(null);
  const [pendingAction, setPendingAction] = useState(null);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const [config, setConfig] = useState(null);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const stopTimerRef = useRef(null);
  const audioRef = useRef(null);
  const scrollRef = useRef(null);
  const t = TEXT[language];

  useEffect(() => {
    const openAssistant = () => setOpen(true);
    window.addEventListener(OPEN_ASSISTANT_EVENT, openAssistant);
    return () => window.removeEventListener(OPEN_ASSISTANT_EVENT, openAssistant);
  }, []);

  useEffect(() => () => {
    clearTimeout(stopTimerRef.current);
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    audioRef.current?.pause();
    if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, pendingAction]);

  // Load capabilities and resume the last conversation the first time the panel opens.
  useEffect(() => {
    if (!open || historyLoaded) return undefined;
    let cancelled = false;
    (async () => {
      const [configResult, historyResult] = await Promise.allSettled([
        api.getAssistantConfig(),
        (async () => {
          const stored = readStoredConversation();
          return stored ? api.getAssistantConversation(stored) : null;
        })(),
      ]);
      if (cancelled) return;
      if (configResult.status === 'fulfilled') setConfig(configResult.value);
      if (historyResult.status === 'fulfilled' && historyResult.value) {
        const history = historyResult.value;
        setConversationId(history.conversation._id);
        setMessages(history.messages.map((message) => ({ sender: message.sender, text: message.text, data: message.data })));
        setPendingAction(history.pendingAction || null);
      } else if (historyResult.status === 'rejected') {
        storeConversation(null);
      }
      setHistoryLoaded(true);
    })();
    return () => { cancelled = true; };
  }, [open, historyLoaded]);

  const playBrowserVoice = (value, lang) => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return false;
    const voices = window.speechSynthesis.getVoices();
    const voice = voices.find((item) => item.lang.toLowerCase().startsWith(lang));
    if (!voice) return false;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(value);
    utterance.lang = lang === 'ur' ? 'ur-PK' : 'en-US';
    utterance.voice = voice;
    window.speechSynthesis.speak(utterance);
    return true;
  };

  // English uses the free on-device voice when one exists; Urdu (rarely
  // installed on devices) and devices without voices use Gemini speech.
  const speak = async (value, lang = language) => {
    if (!value) return;
    audioRef.current?.pause();
    if (lang === 'en' && playBrowserVoice(value, 'en')) return;
    if (config?.voice?.speech === false) {
      playBrowserVoice(value, lang);
      return;
    }
    try {
      const audio = await api.speakAssistantText({ text: value.slice(0, 1500), language: lang });
      const player = new Audio(`data:${audio.mimeType};base64,${audio.audioBase64}`);
      audioRef.current = player;
      await player.play();
    } catch {
      playBrowserVoice(value, lang);
    }
  };

  const remember = (id) => {
    setConversationId(id);
    storeConversation(id);
  };

  const send = async (value = text, inputMode = 'text') => {
    const message = value.trim();
    if (!message || busy) return;
    setText('');
    setBusy(true);
    setMessages((current) => [...current, { sender: 'user', text: message }]);
    try {
      const result = await api.sendAssistantMessage({ text: message, language, conversationId, inputMode, pagePath: pathname });
      remember(result.conversationId);
      setPendingAction(result.pendingAction || null);
      setMessages((current) => [...current, { sender: 'assistant', text: result.reply, data: result.data }]);
      if (inputMode === 'voice' || mode === 'voice') speak(result.reply, result.language);
    } catch (error) {
      if (error.status === 404) remember(null);
      setMessages((current) => [...current, { sender: 'assistant', text: error.message || t.sorry }]);
    } finally {
      setBusy(false);
    }
  };

  const transcribe = async (blob, type) => {
    setTranscribing(true);
    try {
      const form = new FormData();
      form.append('audio', blob, `voice.${extensionFor(type)}`);
      form.append('language', language);
      const result = await api.transcribeAssistantAudio(form);
      if (!result.text) {
        setVoiceError(t.nothingHeard);
        return;
      }
      await send(result.text, 'voice');
    } catch (error) {
      setVoiceError(error.message || t.sorry);
    } finally {
      setTranscribing(false);
    }
  };

  const startRecording = async () => {
    setVoiceError('');
    const type = pickRecordingType();
    if (type === null || !navigator.mediaDevices?.getUserMedia) {
      setVoiceError(t.noRecorder);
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
        clearTimeout(stopTimerRef.current);
        stream.getTracks().forEach((track) => track.stop());
        setRecording(false);
        const mimeType = recorder.mimeType || type || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        if (blob.size > 1000) transcribe(blob, mimeType);
        else setVoiceError(t.nothingHeard);
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      stopTimerRef.current = setTimeout(() => recorder.state === 'recording' && recorder.stop(), MAX_RECORDING_MS);
    } catch {
      setVoiceError(t.micBlocked);
    }
  };

  const stopRecording = () => {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  };

  const confirm = async (confirmed) => {
    if (!pendingAction) return;
    setBusy(true);
    try {
      const result = await api.confirmAssistantAction({ actionId: pendingAction.id, confirmed });
      setMessages((current) => [...current, {
        sender: 'assistant',
        text: result.message,
        data: result.job ? { jobs: [result.job] } : undefined,
      }]);
      if (mode === 'voice') speak(result.message);
    } catch (error) {
      setMessages((current) => [...current, { sender: 'assistant', text: error.message || t.sorry }]);
    } finally {
      setPendingAction(null);
      setBusy(false);
    }
  };

  const newChat = () => {
    remember(null);
    setMessages([]);
    setPendingAction(null);
    setVoiceError('');
  };

  const suggestions = config?.suggestions?.[language] || [];
  const voiceBusy = recording || transcribing || busy;

  return (
    <>
      {open && (
        <section
          className={`fixed end-4 z-[90] flex w-[min(25rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-3xl border border-neutral-200 bg-white shadow-strong ${
            raised
              ? 'bottom-40 h-[min(36rem,calc(100dvh-11rem))] lg:bottom-20 lg:h-[min(36rem,calc(100dvh-6rem))]'
              : 'bottom-20 h-[min(36rem,calc(100dvh-6rem))]'
          }`}
          aria-label={t.title}
        >
          <header className="flex items-center justify-between gap-2 bg-primary px-4 py-3 text-white">
            <div className="flex items-center gap-2"><Bot className="h-5 w-5" /><span className="font-black">{t.title}</span></div>
            <div className="flex items-center gap-3">
              <button type="button" onClick={newChat} aria-label={t.newChat} title={t.newChat}><RotateCcw className="h-4 w-4" /></button>
              <button type="button" onClick={() => setOpen(false)} aria-label={t.close}><X className="h-5 w-5" /></button>
            </div>
          </header>
          <div className="grid grid-cols-2 gap-1 border-b border-neutral-100 bg-neutral-50 p-2" role="tablist" aria-label={t.mode}>
            <button type="button" role="tab" aria-selected={mode === 'chat'} onClick={() => setMode('chat')} className={`inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-bold ${mode === 'chat' ? 'bg-white text-primary shadow-sm' : 'text-neutral-500'}`}>
              <MessageSquare className="h-4 w-4" /> {t.chatTab}
            </button>
            <button type="button" role="tab" aria-selected={mode === 'voice'} onClick={() => setMode('voice')} className={`inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-bold ${mode === 'voice' ? 'bg-white text-primary shadow-sm' : 'text-neutral-500'}`}>
              <Mic className="h-4 w-4" /> {t.voiceTab}
            </button>
          </div>
          <div className="flex items-center justify-between border-b border-neutral-100 px-4 py-2 text-xs font-bold text-neutral-500">
            <span>English / اردو</span>
            <select value={language} onChange={(event) => setLanguage(event.target.value)} aria-label={t.language} className="rounded-lg border border-neutral-200 px-2 py-1">
              <option value="en">English</option><option value="ur">اردو</option>
            </select>
          </div>

          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto bg-neutral-50 p-4" aria-live="polite">
            {!messages.length && (
              <div className="space-y-2">
                <p dir="auto" className="rounded-2xl bg-white p-3 text-sm text-neutral-600">{t.intro}</p>
                <div className="flex flex-wrap gap-2">
                  {suggestions.map((suggestion) => (
                    <button key={suggestion} type="button" dir="auto" disabled={busy} onClick={() => send(suggestion)} className="rounded-full border border-primary/30 bg-white px-3 py-1 text-xs font-semibold text-primary hover:bg-primary/5">
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((message, index) => (
              <div key={`${message.sender}-${index}`} className={`max-w-[90%] rounded-2xl p-3 text-sm ${message.sender === 'user' ? 'ms-auto bg-primary text-white' : 'bg-white text-neutral-800 shadow-sm'}`}>
                <p dir="auto" className="whitespace-pre-line">{message.text}</p>
                {message.data?.jobs?.length > 0 && (
                  <div className="mt-3 space-y-2 border-t border-neutral-100 pt-2">
                    {message.data.jobs.slice(0, 5).map((job) => {
                      const href = jobHref(job, pathname);
                      const body = (
                        <>
                          <AutoText as="p" className="font-bold text-neutral-800" text={job.title} />
                          <p className="mt-1 text-neutral-500">
                            {job.status ? tStatus(job.status) : ''}
                            {job.location?.city ? ` · ${tCity(job.location.city)}` : ''}
                            {job.totalBids !== undefined ? ` · ${job.totalBids} ${t.bids}` : ''}
                          </p>
                        </>
                      );
                      return href
                        ? <Link key={job._id} href={href} className="block rounded-xl bg-neutral-50 p-2 text-xs hover:bg-primary/5">{body}</Link>
                        : <div key={job._id} className="rounded-xl bg-neutral-50 p-2 text-xs">{body}</div>;
                    })}
                  </div>
                )}
                {message.data?.bids?.length > 0 && (
                  <div className="mt-3 space-y-2 border-t border-neutral-100 pt-2">
                    {message.data.bids.slice(0, 5).map((bid) => (
                      <div key={bid._id} className="rounded-xl bg-neutral-50 p-2 text-xs">
                        {bid.job?.title
                          ? <AutoText as="p" className="font-bold text-neutral-800" text={bid.job.title} />
                          : <p className="font-bold text-neutral-800">{bid.worker?.name || t.bids}</p>}
                        <p className="mt-1 text-neutral-500">{tStatus(bid.status)} · {formatMoney(bid.amount)}</p>
                      </div>
                    ))}
                  </div>
                )}
                {message.data?.navigation?.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2 border-t border-neutral-100 pt-2">
                    {message.data.navigation.filter((entry) => !entry.path.includes('{')).slice(0, 3).map((entry) => (
                      <Link key={entry.topic} href={entry.path} className="rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">
                        {t.open}: {entry.topic}
                      </Link>
                    ))}
                  </div>
                )}
                {message.sender === 'assistant' && (
                  <button type="button" onClick={() => speak(message.text)} className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-primary">
                    <Volume2 className="h-3 w-3" /> {t.listen}
                  </button>
                )}
              </div>
            ))}
            {busy && <div className="inline-flex items-center gap-2 rounded-2xl bg-white p-3 text-sm text-neutral-500 shadow-sm"><Loader2 className="h-4 w-4 animate-spin" /> …</div>}
            {pendingAction && (
              <div className="rounded-2xl border border-warning/30 bg-warning-light p-3 text-sm" role="group" aria-label={t.confirmTitle}>
                <p className="font-bold">{t.confirmTitle}</p>
                <p dir="auto" className="mt-1 text-xs text-neutral-700">{pendingAction.summary}</p>
                {pendingAction.action === 'create_job' && (
                  <dl className="mt-2 grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 text-xs">
                    {Object.entries(t.fields).filter(([key]) => pendingAction.payload?.[key]).map(([key, label]) => (
                      <div key={key} className="contents">
                        <dt className="font-semibold text-neutral-500">{label}</dt>
                        <dd dir="auto" className="line-clamp-3 text-neutral-800">{pendingAction.payload[key]}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                <div className="mt-3 flex gap-2">
                  <button type="button" disabled={busy} onClick={() => confirm(true)} className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-2 font-bold text-white disabled:opacity-50"><Check className="h-4 w-4" /> {t.confirm}</button>
                  <button type="button" disabled={busy} onClick={() => confirm(false)} className="rounded-lg border border-neutral-300 px-3 py-2 font-bold disabled:opacity-50">{t.cancel}</button>
                </div>
              </div>
            )}
          </div>

          {voiceError && <p role="alert" className="px-4 py-2 text-xs font-semibold text-error"><AutoText text={voiceError} /></p>}
          {mode === 'voice' ? (
            <div className="border-t border-neutral-100 p-3">
              <p className="mb-2 text-center text-xs text-neutral-500" dir="auto">
                {recording ? t.recording : transcribing ? t.transcribing : t.tapToSpeak}
              </p>
              <button
                type="button"
                disabled={transcribing || busy}
                onClick={recording ? stopRecording : startRecording}
                aria-pressed={recording}
                className={`flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 font-bold text-white ${recording ? 'bg-error' : 'bg-primary'} disabled:opacity-50`}
              >
                {recording ? <Square className="h-5 w-5" /> : transcribing ? <Loader2 className="h-5 w-5 animate-spin" /> : <Mic className="h-5 w-5" />}
                {recording ? t.stop : t.start}
              </button>
            </div>
          ) : (
            <form onSubmit={(event) => { event.preventDefault(); send(text, 'text'); }} className="flex gap-2 border-t border-neutral-100 p-3">
              <input
                value={text}
                dir="auto"
                maxLength={config?.maxMessageLength || 2000}
                onChange={(event) => setText(event.target.value)}
                placeholder={t.placeholder}
                aria-label={t.message}
                className="min-w-0 flex-1 rounded-xl border border-neutral-200 px-3 py-2 text-sm outline-none focus:border-primary"
              />
              <button type="button" disabled={voiceBusy} onClick={() => { setMode('voice'); startRecording(); }} aria-label={t.speak} className="rounded-xl border border-neutral-200 p-2 text-primary disabled:opacity-50">
                <Mic className="h-5 w-5" />
              </button>
              <button type="submit" disabled={busy || !text.trim()} aria-label={t.send} className="rounded-xl bg-primary p-2 text-white disabled:opacity-50">
                {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
              </button>
            </form>
          )}
        </section>
      )}
      <button type="button" onClick={() => setOpen((value) => !value)} aria-label={open ? 'Close Serviqo assistant' : 'Open Serviqo assistant'} className={`fixed end-4 z-[90] inline-flex h-14 items-center gap-2 rounded-full bg-green-800 px-5 text-white shadow-strong transition-colors hover:bg-green-700 ${raised ? 'bottom-24 lg:bottom-4' : 'bottom-4'}`}>
        <Bot className="h-6 w-6" aria-hidden="true" />
        <span className="font-bold">{t.launcher}</span>
      </button>
    </>
  );
}
