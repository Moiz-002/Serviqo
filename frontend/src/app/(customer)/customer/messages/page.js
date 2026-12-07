'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  Send,

  Image as ImageIcon,
  Mic,
  Square,
  MapPin,
  Plus,
  Trash2,
  Check,
  CheckCheck,
  ChevronLeft,
  X,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import * as api from '@/lib/api';
import { getRealtimeSocket } from '@/lib/realtime';
import { useToast } from '@/components/ui/ToastProvider';
import { SkeletonBlock } from '@/components/ui/LoadingStates';
import AutoText from '@/components/i18n/AutoText';
import { useLanguage } from '@/i18n/LanguageProvider';

const MAX_CHAT_IMAGE_SIZE = 5 * 1024 * 1024;
const CHAT_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

export default function MessagesPage() {
  const [conversations, setConversations] = useState([]);
  const [isConversationsLoading, setIsConversationsLoading] = useState(true);
  const [activeConv, setActiveConv] = useState(null);
  const [messages, setMessages] = useState([]);
  const [isMessagesLoading, setIsMessagesLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [selectedImage, setSelectedImage] = useState(null);
  const [previewImage, setPreviewImage] = useState(null);
  const [isSending, setIsSending] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const mediaRecorderRef = useRef(null);
  const recChunksRef = useRef([]);
  const recTimerRef = useRef(null);
  const recSecondsRef = useRef(0);
  const recCancelledRef = useRef(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const attachRef = useRef(null);
  const scrollRef = useRef(null);
  const scrollModeRef = useRef('auto');
  const activeConvIdRef = useRef(null);
  const [showMobileList, setShowMobileMobileList] = useState(true);
  const [myUserId, setMyUserId] = useState(null);
  const [typingState, setTypingState] = useState(null);
    const typingTimeoutRef = useRef(null);
  const typingResetRef = useRef(null);
  const typingConversationRef = useRef(null);
  const imageInputRef = useRef(null);
  const { push: showToast } = useToast();
  const { t, tCategory, locale } = useLanguage();
  const [query, setQuery] = useState('');
  const timeLocale = locale === 'ur' ? 'ur-PK' : 'en-PK';
  const roleLabel = (person) => (person?.serviceCategory
    ? tCategory(person.serviceCategory)
    : person?.role === 'worker' ? t('payments.worker') : person?.role === 'customer' ? t('payments.customer') : '');
  const formatClock = (date) => (date ? new Date(date).toLocaleTimeString(timeLocale, { hour: '2-digit', minute: '2-digit' }) : '');

  useEffect(() => {
    let cancelled = false;
    const searchParams = new URLSearchParams(window.location.search);
    api.getMe().then((data) => setMyUserId((data.user || data)._id)).catch(() => {});
    api.getConversations()
      .then((data) => {
        if (cancelled) return;
        const convs = data.conversations || [];
        setConversations(convs);
        if (searchParams.get('conversation')) {
          const requested = convs.find((conversation) => conversation._id === searchParams.get('conversation'));
          if (requested) {
            setIsMessagesLoading(true);
            setActiveConv(requested);
          }
        } else if (convs.length > 0) {
          setIsMessagesLoading(true);
          setActiveConv(convs[0]);
        }
        if (searchParams.get('participantId')) {
          api.getOrCreateConversation({
            participantId: searchParams.get('participantId'),
            jobId: searchParams.get('jobId') || undefined,
          }).then(({ conversation }) => {
            setConversations((current) => [
              conversation,
              ...current.filter((item) => item._id !== conversation._id),
            ]);
            setIsMessagesLoading(true);
            setActiveConv(conversation);
          }).catch((err) => showToast(err.message || t('chat.startFailed'), 'error'));
        }
      })
      .catch((err) => {
        if (!cancelled) showToast(err.message || t('chat.loadFailed'), 'error');
      })
      .finally(() => {
        if (!cancelled) setIsConversationsLoading(false);
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showToast]);

  useEffect(() => {
    if (!activeConv) return;
    const socket = getRealtimeSocket();
    socket.emit('conversation:join', activeConv._id);
    const onMessage = ({ conversationId, message: incoming }) => {
      setConversations((current) => current.map((conversation) => (
        String(conversation._id) === String(conversationId)
          ? {
            ...conversation,
            lastMessage: incoming.text
              || (incoming.imageUrl ? t('chat.photo') : incoming.audioUrl ? t('chat.voiceMessage') : incoming.location ? t('chat.location') : ''),
            lastMessageAt: incoming.createdAt || new Date().toISOString(),
            unreadCount: String(conversationId) === String(activeConv._id)
              ? 0
              : (conversation.unreadCount || 0) + 1,
          }
          : conversation
      )));
      if (String(conversationId) !== String(activeConv._id)) return;
      scrollModeRef.current = 'smooth';
      setMessages((current) => (
        current.some((item) => item._id === incoming._id) ? current : [...current, incoming]
      ));
      // The chat is open, so the message is read; no need to refetch the thread.
      socket.emit('message:read', {
        conversationId,
        messageIds: [incoming._id],
      });
    };
    const onMessageSent = ({ conversationId, message: outgoing }) => {
      if (String(conversationId) !== String(activeConv._id)) return;
      setMessages((current) => (
        current.some((item) => item._id === outgoing._id || (item.pending && item.text === outgoing.text))
          ? current
          : [...current, outgoing]
      ));
    };
    const onMessageStatus = ({ conversationId, messageIds, status }) => {
      if (String(conversationId) !== String(activeConv._id) || !Array.isArray(messageIds)) return;
      const ids = new Set(messageIds.map(String));
      setMessages((current) => current.map((item) => (
        ids.has(String(item._id))
          ? { ...item, deliveryStatus: status, isRead: status === 'read' || item.isRead }
          : item
      )));
    };
    const onTyping = ({ conversationId, userId, role, isTyping }) => {
      if (String(conversationId) !== String(activeConv._id) || String(userId) === String(myUserId)) return;
      if (typingResetRef.current) clearTimeout(typingResetRef.current);
      if (!isTyping) {
        setTypingState(null);
        return;
      }
      setTypingState({
        conversationId: String(conversationId),
        role,
      });
      typingResetRef.current = setTimeout(() => setTypingState(null), 2500);
    };
    socket.on('message:created', onMessage);
    socket.on('message:sent', onMessageSent);
    socket.on('message:status', onMessageStatus);
    socket.on('conversation:typing', onTyping);
    return () => {
      if (typingConversationRef.current === String(activeConv._id)) {
        socket.emit('conversation:typing', { conversationId: activeConv._id, isTyping: false });
        typingConversationRef.current = null;
      }
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      socket.emit('conversation:leave', activeConv._id);
      socket.off('message:created', onMessage);
      socket.off('message:sent', onMessageSent);
      socket.off('message:status', onMessageStatus);
      socket.off('conversation:typing', onTyping);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConv, myUserId, showToast]);

  useEffect(() => {
    if (!activeConv) return;
    let cancelled = false;
    api.getMessages(activeConv._id)
      .then((data) => {
        if (cancelled) return;
        scrollModeRef.current = 'auto';
        setMessages(data.messages || []);
        setConversations((current) => current.map((conversation) => (
          String(conversation._id) === String(activeConv._id)
            ? { ...conversation, unreadCount: 0 }
            : conversation
        )));
      })
      .catch((err) => {
        if (!cancelled) showToast(err.message || t('chat.messagesFailed'), 'error');
      })
      .finally(() => {
        if (!cancelled) setIsMessagesLoading(false);
      });
    return () => { cancelled = true; };
    // t only supplies fallback error text; switching language must not reload the chat.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConv, showToast]);

  useEffect(() => {
    const pane = scrollRef.current;
    if (!pane) return;
    pane.scrollTo({ top: pane.scrollHeight, behavior: scrollModeRef.current });
    scrollModeRef.current = 'smooth';
  }, [messages]);

  useEffect(() => { activeConvIdRef.current = activeConv?._id || null; }, [activeConv]);

  // Attachment menu: close on outside click or Escape.
  useEffect(() => {
    if (!attachOpen) return undefined;
    const onDown = (event) => {
      if (!attachRef.current?.contains(event.target)) setAttachOpen(false);
    };
    const onKey = (event) => { if (event.key === 'Escape') setAttachOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [attachOpen]);

  // Stop any recording when leaving the page.
  useEffect(() => () => {
    recCancelledRef.current = true;
    if (recTimerRef.current) clearInterval(recTimerRef.current);
    try { mediaRecorderRef.current?.stop(); } catch (_) { /* ignore */ }
  }, []);

  useEffect(() => () => {
    if (selectedImage?.previewUrl) URL.revokeObjectURL(selectedImage.previewUrl);
  }, [selectedImage]);

  const handleSend = async () => {
    if ((!message.trim() && !selectedImage) || !activeConv || isSending) return;
    const text = message.trim();
    const image = selectedImage;
    const optimisticId = `optimistic-${Date.now()}`;
    const optimisticMessage = {
      _id: optimisticId,
      sender: { _id: myUserId },
      text,
      imageUrl: image?.previewUrl,
      createdAt: new Date().toISOString(),
      deliveryStatus: 'sent',
      pending: true,
    };
    scrollModeRef.current = 'smooth';
    setMessages((current) => [...current, optimisticMessage]);
    setMessage('');
    setIsSending(true);
    const socket = getRealtimeSocket();
    socket.emit('conversation:typing', { conversationId: activeConv._id, isTyping: false });
    typingConversationRef.current = null;
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    try {
      let body = { text };
      if (image) {
        body = new FormData();
        if (text) body.append('text', text);
        body.append('image', image.file);
      }
      const data = await api.sendMessage(activeConv._id, body);
      const outgoing = data.message || optimisticMessage;
      setMessages((current) => {
        const withoutOptimistic = current.filter((item) => item._id !== optimisticId);
        return withoutOptimistic.some((item) => item._id === outgoing._id)
          ? withoutOptimistic
          : [...withoutOptimistic, outgoing];
      });
      setSelectedImage(null);
      setConversations((current) => current.map((conversation) => (
        String(conversation._id) === String(activeConv._id)
          ? { ...conversation, lastMessage: text || (image ? t('chat.photo') : ''), lastMessageAt: outgoing.createdAt }
          : conversation
      )));
    } catch (err) {
      setMessages((current) => current.filter((item) => item._id !== optimisticId));
      setMessage(text);
      showToast(err.message || t('chat.sendFailed'), 'error');
    } finally {
      setIsSending(false);
    }
  };

  const handleImageSelection = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!CHAT_IMAGE_TYPES.includes(file.type)) {
      showToast(t('chat.badType'), 'error');
      return;
    }
    if (file.size > MAX_CHAT_IMAGE_SIZE) {
      showToast(t('chat.tooBig'), 'error');
      return;
    }
    setSelectedImage({
      file,
      previewUrl: URL.createObjectURL(file),
    });
  };

  const sendAttachment = async (body, previewText) => {
    if (!activeConv || isSending) return;
    setIsSending(true);
    scrollModeRef.current = 'smooth';
    try {
      const data = await api.sendMessage(activeConv._id, body);
      const outgoing = data.message;
      if (outgoing) {
        setMessages((current) => (current.some((m) => m._id === outgoing._id) ? current : [...current, outgoing]));
        setConversations((current) => current.map((c) => (
          String(c._id) === String(activeConv._id)
            ? { ...c, lastMessage: previewText, lastMessageAt: outgoing.createdAt }
            : c)));
      }
    } catch (err) {
      showToast(err.message || t('chat.sendFailed'), 'error');
    } finally {
      setIsSending(false);
    }
  };

  const startRecording = async () => {
    setAttachOpen(false);
    if (isRecording || isSending) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast(t('chat.micDenied'), 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const conversationId = activeConvIdRef.current;
      recChunksRef.current = [];
      recSecondsRef.current = 0;
      recCancelledRef.current = false;
      recorder.ondataavailable = (e) => { if (e.data.size) recChunksRef.current.push(e.data); };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        if (recTimerRef.current) clearInterval(recTimerRef.current);
        recTimerRef.current = null;
        // Read the duration from the ref: state here would be stale.
        const seconds = recSecondsRef.current;
        setIsRecording(false);
        setRecSeconds(0);
        if (recCancelledRef.current || conversationId !== activeConvIdRef.current) return;
        const blob = new Blob(recChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 1200) return;
        const form = new FormData();
        form.append('audio', blob, 'voice.webm');
        form.append('audioDuration', String(seconds));
        await sendAttachment(form, t('chat.voiceMessage'));
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecSeconds(0);
      recTimerRef.current = setInterval(() => {
        recSecondsRef.current += 1;
        setRecSeconds(recSecondsRef.current);
        if (recSecondsRef.current >= 120) stopRecording();
      }, 1000);
    } catch (err) {
      showToast(t('chat.micDenied'), 'error');
    }
  };

  const stopRecording = () => {
    try {
      if (mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.stop();
    } catch (_) { /* ignore */ }
  };

  const cancelRecording = () => {
    recCancelledRef.current = true;
    stopRecording();
  };

  const handleAttach = (id) => {
    if (id === 'photo') pickPhoto();
    else if (id === 'voice') startRecording();
    else if (id === 'location') shareLocation();
  };

  const pickPhoto = () => {
    setAttachOpen(false);
    imageInputRef.current?.click();
  };

  const shareLocation = () => {
    setAttachOpen(false);
    if (!navigator.geolocation) {
      showToast(t('chat.noGeo') || 'Location is not available on this device.', 'error');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => sendAttachment(
        { lat: pos.coords.latitude, lng: pos.coords.longitude },
        t('chat.location')),
      () => showToast(t('chat.geoDenied') || 'Allow location access to share your location.', 'error'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const handleMessageChange = (event) => {
    const nextMessage = event.target.value;
    setMessage(nextMessage);
    if (!activeConv) return;
    const socket = getRealtimeSocket();
    const conversationId = String(activeConv._id);
    if (nextMessage.trim() && typingConversationRef.current !== conversationId) {
      typingConversationRef.current = conversationId;
      socket.emit('conversation:typing', { conversationId, isTyping: true });
    } else if (!nextMessage.trim() && typingConversationRef.current === conversationId) {
      typingConversationRef.current = null;
      socket.emit('conversation:typing', { conversationId, isTyping: false });
    }
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    if (nextMessage.trim()) {
      typingTimeoutRef.current = setTimeout(() => {
        if (typingConversationRef.current !== conversationId) return;
        typingConversationRef.current = null;
        socket.emit('conversation:typing', { conversationId, isTyping: false });
      }, 1500);
    }
  };

  const getOtherParticipant = (conv) => {
    return conv.participants?.find((p) => p._id !== myUserId) || conv.participants?.[0] || {};
  };
  const typingRole = typingState?.conversationId === String(activeConv?._id)
    ? typingState.role
    : '';

  return (
    <div className="flex h-[calc(100dvh-10rem)] gap-4 animate-in fade-in duration-500 md:h-[calc(100vh-140px)] md:min-h-[600px] md:gap-6">
      {/* Contact List */}
      <Card className={`
        w-full md:w-80 lg:w-96 p-0 border-neutral-200/60 overflow-hidden flex flex-col shrink-0
        ${!showMobileList ? 'hidden md:flex' : 'flex'}
      `}>
        <div className="p-6 border-b border-neutral-100">
          <h1 className="text-2xl font-black text-text-primary tracking-tight">{t('chat.title')}</h1>
          <div className="relative mt-4">
            <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-tertiary" />
            <input 
              type="text" 
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('chat.search')}
              aria-label={t('chat.search')} 
              className="w-full ps-10 pe-4 py-2.5 bg-neutral-50 border border-border rounded-xl text-sm font-medium outline-none focus:border-primary transition-all"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {isConversationsLoading ? (
            <div className="space-y-4 p-4" role="status" aria-label={t('common.loading')}>
              {Array.from({ length: 5 }, (_, index) => (
                <div key={index} className="flex items-center gap-4">
                  <SkeletonBlock className="h-12 w-12 shrink-0 rounded-full" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <SkeletonBlock className="h-4 w-2/3" />
                    <SkeletonBlock className="h-3 w-full" />
                  </div>
                </div>
              ))}
            </div>
          ) : conversations.length === 0 ? (
            <div className="p-8 text-center text-sm text-text-tertiary">{t('chat.noConversations')}</div>
          ) : conversations.filter((conv) => {
            const q = query.trim().toLowerCase();
            return !q || String(getOtherParticipant(conv).name || '').toLowerCase().includes(q);
          }).map((conv) => {
            const other = getOtherParticipant(conv);
            const lastMsg = conv.lastMessage;
            return (
              <button
                type="button"
                key={conv._id}
                onClick={() => {
                  if (activeConv?._id !== conv._id) setIsMessagesLoading(true);
                  setActiveConv(conv);
                  setShowMobileMobileList(false);
                }}
                className={`
                  w-full p-4 flex gap-4 transition-all border-s-4
                  ${activeConv?._id === conv._id
                    ? 'bg-primary-subtle border-primary'
                    : 'bg-white border-transparent hover:bg-neutral-50'}
                `}
              >
                <div className="relative shrink-0">
                  <div className="w-12 h-12 rounded-full overflow-hidden border border-neutral-100 bg-neutral-50">
                    {other.profilePicture ? (
                      <img src={other.profilePicture} alt={other.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-primary-light text-primary font-black">
                        {(other.name || 'U').charAt(0)}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex-1 min-w-0 text-start">
                  <div className="flex justify-between items-start mb-1">
                    <h4 className="font-black text-text-primary text-sm truncate">{other.name || t('chat.unknown')}</h4>
                    <span className="text-[10px] font-bold text-text-tertiary uppercase">
                      {formatClock(conv.updatedAt)}
                    </span>
                  </div>
                  <p className="text-xs text-text-secondary font-medium mb-1 uppercase tracking-widest">{roleLabel(other)}</p>
                  <AutoText
                    as="p"
                    className="text-xs truncate font-medium text-text-tertiary"
                    text={lastMsg?.text || lastMsg?.content || (typeof lastMsg === 'string' ? lastMsg : '') || t('chat.noMessages')}
                  />
                </div>
                {conv.unreadCount > 0 && (
                  <span className="self-center flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[10px] font-black text-white" aria-label={t('chat.unread', { count: conv.unreadCount })}>
                    {conv.unreadCount > 99 ? '99+' : conv.unreadCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </Card>

      {/* Chat Window */}
      <Card className={`
        flex-1 p-0 border-neutral-200/60 overflow-hidden flex flex-col
        ${showMobileList ? 'hidden md:flex' : 'flex'}
      `}>
        {/* Chat Header */}
        <div className="p-4 md:p-6 border-b border-neutral-100 flex items-center justify-between bg-white/50 backdrop-blur-sm sticky top-0 z-10">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setShowMobileMobileList(true)}
              className="md:hidden p-2 hover:bg-neutral-100 rounded-xl transition-colors"
              aria-label={t('chat.backToList')}
            >
              <ChevronLeft className="w-5 h-5 text-text-secondary rtl:rotate-180" />
            </button>
            {activeConv && (() => {
              const other = getOtherParticipant(activeConv);
              return (
                <>
                  <div className="w-10 h-10 rounded-full overflow-hidden border border-neutral-100 bg-neutral-50 shrink-0">
                    {other.profilePicture ? (
                      <img src={other.profilePicture} alt={other.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center bg-primary-light text-primary font-black">
                        {(other.name || 'U').charAt(0)}
                      </div>
                    )}
                  </div>
                  <div>
                    <h3 className="font-black text-text-primary leading-tight">{other.name || t('chat.unknown')}</h3>
                    <p className={`text-[10px] font-black uppercase tracking-widest mt-0.5 ${typingRole ? 'text-green-800' : 'text-text-tertiary'}`} aria-live="polite">
                      {typingRole
                        ? t(typingRole === 'customer' ? 'chat.customerTyping' : 'chat.workerTyping')
                        : roleLabel(other)}
                    </p>
                  </div>
                </>
              );
            })()}
          </div>
        </div>

        {/* Messages Content */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto overscroll-contain p-6 space-y-6 bg-neutral-50/30">
          {isMessagesLoading ? (
            <div className="space-y-5 py-6" role="status" aria-label={t('common.loading')}>
              <SkeletonBlock className="h-12 w-3/5 max-w-md rounded-2xl" />
              <SkeletonBlock className="ms-auto h-16 w-2/3 max-w-lg rounded-2xl" />
              <SkeletonBlock className="h-14 w-1/2 max-w-sm rounded-2xl" />
            </div>
          ) : messages.length === 0 ? (
            <div className="text-center text-sm text-text-tertiary py-12">{t('chat.sayHello')}</div>
          ) : messages.map((msg) => {
            const isMe = msg.sender?._id === myUserId || msg.sender === myUserId;
            return (
              <div key={msg._id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                <div className={`
                  max-w-[80%] md:max-w-[70%] p-4 rounded-2xl shadow-sm
                  ${isMe
                    ? 'bg-primary text-white rounded-se-none'
                    : 'bg-white border border-neutral-100 text-text-primary rounded-ss-none'}
                `}>
                  {msg.imageUrl && (
                    <button
                      type="button"
                      className="mb-2 block overflow-hidden rounded-xl"
                      onClick={() => setPreviewImage(api.getImageUrl(msg.imageUrl))}
                      aria-label={t('chat.viewPhoto')}
                    >
                      <img
                        src={api.getImageUrl(msg.imageUrl)}
                        alt={t('chat.photo')}
                        className="max-h-72 max-w-full rounded-xl object-contain"
                        loading="lazy"
                      />
                    </button>
                  )}
                  {msg.audioUrl && (
                    <audio controls src={msg.audioUrl} className="mb-2 h-10 w-56 max-w-full">
                      <track kind="captions" />
                    </audio>
                  )}
                  {msg.location && typeof msg.location.lat === 'number' && (
                    <a
                      href={`https://maps.google.com/?q=${msg.location.lat},${msg.location.lng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`mb-2 flex items-center gap-2 rounded-xl border p-2 ${isMe ? 'border-white/30' : 'border-neutral-200'}`}
                    >
                      <MapPin className="h-5 w-5 shrink-0" />
                      <span className="text-sm font-semibold underline">{msg.location.label || t('chat.openLocation') || 'Open shared location'}</span>
                    </a>
                  )}
                  {(msg.text || msg.content) && (
                    <AutoText as="p" className="text-sm font-medium leading-relaxed whitespace-pre-line" text={msg.text || msg.content} />
                  )}
                  <div className={`flex items-center gap-1 mt-2 ${isMe ? 'justify-end text-primary-light' : 'justify-start text-text-tertiary'}`}>
                    <span className="text-[9px] font-bold uppercase">
                      {formatClock(msg.createdAt)}
                    </span>
                    {isMe && (msg.deliveryStatus === 'read' || msg.isRead
                      ? <CheckCheck className="w-4 h-4 text-emerald-300" aria-label={t('chat.read')} />
                      : msg.deliveryStatus === 'delivered'
                        ? <CheckCheck className="w-4 h-4 text-primary-light" aria-label={t('chat.delivered')} />
                        : <Check className="w-3 h-3" aria-label={t('chat.sent')} />
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Chat Input */}
        <div className="p-4 md:p-6 bg-white border-t border-neutral-100">
          {selectedImage && (
            <div className="mx-auto mb-3 flex max-w-5xl items-center gap-3 rounded-xl border border-border bg-neutral-50 p-2">
              <img src={selectedImage.previewUrl} alt="" className="h-14 w-14 rounded-lg object-cover" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-text-primary">{selectedImage.file.name}</p>
                <p className="text-xs text-text-tertiary">{(selectedImage.file.size / (1024 * 1024)).toFixed(1)} MB</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedImage(null)}
                className="rounded-lg p-2 text-text-tertiary hover:bg-neutral-200"
                aria-label={t('chat.removePhoto')}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          {isRecording ? (
            <div className="mx-auto flex max-w-5xl items-center gap-3 rounded-2xl border border-red-200 bg-red-50 px-3 py-2" role="status" aria-live="polite">
              <span className="h-3 w-3 shrink-0 animate-pulse rounded-full bg-red-600" aria-hidden="true" />
              <span className="font-latin flex-1 text-sm font-bold text-red-700">
                {t('chat.recording')} {Math.floor(recSeconds / 60)}:{String(recSeconds % 60).padStart(2, '0')}
              </span>
              <button
                type="button"
                onClick={cancelRecording}
                className="flex h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-red-700 hover:bg-red-100"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" /> {t('chat.cancel')}
              </button>
              <button
                type="button"
                onClick={stopRecording}
                className="flex h-11 items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-bold text-white hover:bg-primary-hover"
              >
                <Send className="h-4 w-4 rtl:-scale-x-100" aria-hidden="true" /> {t('chat.sendVoice')}
              </button>
            </div>
          ) : (
          <div className="mx-auto flex max-w-5xl items-end gap-2 sm:gap-3">
            <input
              ref={imageInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleImageSelection}
              className="hidden"
              tabIndex={-1}
              aria-hidden="true"
            />
            <div ref={attachRef} className="relative mb-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setAttachOpen((open) => !open)}
                disabled={!activeConv}
                aria-haspopup="menu"
                aria-expanded={attachOpen}
                aria-label={t('chat.attach')}
                title={t('chat.attach')}
                className={`flex h-12 w-12 items-center justify-center rounded-2xl border transition-colors disabled:opacity-50 ${attachOpen ? 'border-primary bg-primary-subtle text-primary' : 'border-border bg-white text-text-secondary hover:border-primary hover:text-primary'}`}
              >
                <Plus className={`h-5 w-5 transition-transform duration-150 ${attachOpen ? 'rotate-45' : ''}`} aria-hidden="true" />
              </button>
              {attachOpen && (
                <div role="menu" className="absolute bottom-full start-0 z-20 mb-2 w-60 overflow-hidden rounded-2xl border border-neutral-200 bg-white p-1.5 shadow-xl">
                  {[
                    { id: 'photo', icon: ImageIcon, label: t('chat.attachPhoto'), hint: t('chat.attachPhotoHint') },
                    { id: 'voice', icon: Mic, label: t('chat.recordVoice'), hint: t('chat.recordVoiceHint') },
                    { id: 'location', icon: MapPin, label: t('chat.shareLocation'), hint: t('chat.shareLocationHint') },
                  ].map(({ id, icon: Icon, label, hint }) => (
                    <button
                      key={id}
                      type="button"
                      role="menuitem"
                      onClick={() => handleAttach(id)}
                      disabled={isSending}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start transition-colors hover:bg-neutral-50 disabled:opacity-50"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-subtle text-primary">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-bold text-text-primary">{label}</span>
                        <span className="block text-xs text-text-tertiary">{hint}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex min-h-12 flex-1 items-center rounded-2xl border border-border bg-neutral-50 px-4 transition-colors focus-within:border-primary">
              <input
                type="text"
                value={message}
                onChange={handleMessageChange}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); handleSend(); }
                }}
                placeholder={t('chat.typeMessage')}
                aria-label={t('chat.typeMessage')}
                disabled={!activeConv}
                className="w-full bg-transparent py-3 text-sm font-medium text-text-primary outline-none placeholder:text-text-tertiary"
              />
            </div>

            <button
              type="button"
              onClick={handleSend}
              disabled={(!message.trim() && !selectedImage) || isSending}
              aria-label={t('chat.send')}
              className="mb-0.5 flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary text-white shadow-lg shadow-primary/20 transition-colors hover:bg-primary-hover active:scale-95 disabled:opacity-50"
            >
              <Send className="h-5 w-5 rtl:-scale-x-100" />
            </button>
          </div>
          )}
        </div>
      </Card>
      {previewImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t('chat.viewPhoto')}
          onClick={() => setPreviewImage(null)}
        >
          <button
            type="button"
            className="absolute end-4 top-4 rounded-full bg-black/50 p-3 text-white hover:bg-black/70"
            onClick={() => setPreviewImage(null)}
            aria-label={t('common.close')}
          >
            <X className="h-6 w-6" />
          </button>
          <img
            src={previewImage}
            alt=""
            className="max-h-full max-w-full object-contain"
            onClick={(event) => event.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
