'use client';

import React, { useState, useEffect } from 'react';
import { Plus, Trash2, Upload, X } from 'lucide-react';
import FileUpload from '@/components/ui/FileUpload';
import * as api from '@/lib/api';
import { InlineLoadError, PageDataSkeleton } from '@/components/ui/LoadingStates';
import AutoText from '@/components/i18n/AutoText';
import { useLanguage } from '@/i18n/LanguageProvider';

import { useToast } from '@/components/ui/ToastProvider';
export default function WorkerPortfolioPage() {
  const { t } = useLanguage();
  const toast = useToast();
  const [actionError, setActionError] = useState('');
  const [portfolioItems, setPortfolioItems] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [caption, setCaption] = useState('');
  const [pendingFiles, setPendingFiles] = useState([]);

  useEffect(() => {
    let cancelled = false;
    api.getMe().then((data) => {
      if (cancelled) return;
      const u = data.user || data;
      setPortfolioItems((u.portfolio || []).map((item) => ({
        id: item._id,
        preview: item.image,
        caption: item.title || item.caption || '',
      })));
    }).catch((error) => {
      if (!cancelled) setLoadError(error.message || t('portfolio.loadFailed'));
    }).finally(() => {
      if (!cancelled) setIsLoading(false);
    });
    return () => { cancelled = true; };
    // Runs once; t only supplies fallback error text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (isLoading) return <PageDataSkeleton rows={3} />;

  const handleRemove = async (id) => {
    setActionError('');
    try {
      await api.removePortfolioItem(id);
      setPortfolioItems(prev => prev.filter(item => item.id !== id));
      toast.success(t('toasts.portfolioRemoved'));
    } catch (error) {
      setActionError(error.message || t('portfolio.removeFailed'));
    }
  };

  const handleFilesChange = (files) => {
    setPendingFiles(files);
  };

  const handleUploadSubmit = async () => {
    if (pendingFiles.length === 0) return;
    setIsUploading(true);
    setActionError('');
    try {
      for (const file of pendingFiles) {
        const fd = new FormData();
        fd.append('image', file);
        fd.append('caption', caption || t('portfolio.defaultCaption'));
        const data = await api.addPortfolioItem(fd);
        const item = data.item;
        if (item) {
          setPortfolioItems(prev => [{ id: item._id, preview: item.image, caption: item.title || caption || '' }, ...prev]);
        }
      }
      setShowUploadModal(false);
      setCaption('');
      setPendingFiles([]);
    } catch (error) {
      setActionError(error.message || t('portfolio.uploadFailed'));
    }
    setIsUploading(false);
  };

  return (
    <div className="max-w-6xl mx-auto">
      {loadError && (
        <InlineLoadError message={loadError} onRetry={() => window.location.reload()} className="mb-6" />
      )}
      {actionError && !showUploadModal && (
        <div role="alert" className="mb-6 rounded-xl border border-red-100 bg-red-50 p-4 text-sm text-red-700"><AutoText text={actionError} /></div>
      )}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
        <div>
          <h1 className="text-2xl font-bold text-neutral-900">{t('portfolio.title')}</h1>
          <p className="text-neutral-500 mt-1">{t('portfolio.subtitle')}</p>
        </div>
        <button 
          onClick={() => setShowUploadModal(true)}
          className="flex items-center gap-2 px-6 py-2.5 !bg-primary text-white rounded-xl font-semibold hover:bg-green-800 shadow-md shadow-green-800/20 transition-all"
        >
          <Plus className="w-5 h-5" />
          {t('portfolio.add')}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
        {portfolioItems.map((item) => (
          <div key={item.id} className="group bg-white rounded-2xl border border-neutral-200 shadow-sm overflow-hidden hover:shadow-md transition-all">
            <div className="relative aspect-square">
              <img 
                src={item.preview} 
                alt="" 
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
              />
              <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center justify-center gap-3">
                <button
                  type="button"
                  aria-label={t('portfolio.remove')}
                  onClick={() => handleRemove(item.id)}
                  className="p-2.5 bg-error/80 hover:bg-error text-white rounded-full backdrop-blur-md transition-colors"
                >
                  <Trash2 className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="p-4">
              <AutoText as="p" className="text-sm text-neutral-800 font-medium line-clamp-2" text={item.caption} />
            </div>
          </div>
        ))}

        {/* Empty State / Add Card */}
        <button 
          onClick={() => setShowUploadModal(true)}
          className="aspect-square rounded-2xl border-2 border-dashed border-neutral-200 flex flex-col items-center justify-center gap-3 text-neutral-400 hover:border-green-300 hover:text-green-800 hover:bg-green-50 transition-all group"
        >
          <div className="p-4 bg-neutral-50 rounded-full group-hover:bg-green-100 transition-colors">
            <Upload className="w-8 h-8" />
          </div>
          <span className="font-bold text-sm">{t('portfolio.upload')}</span>
        </button>
      </div>

      {/* Upload Modal */}
      {showUploadModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-lg rounded-2xl shadow-lg overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="p-6 border-b border-neutral-100 flex items-center justify-between">
              <h2 className="text-xl font-bold text-neutral-900">{t('portfolio.add')}</h2>
              <button type="button" aria-label={t('common.close')} onClick={() => setShowUploadModal(false)} className="text-neutral-400 hover:text-neutral-600">
                <X className="w-6 h-6" />
              </button>
            </div>
            <div className="p-8">
              <FileUpload
                onFilesChange={handleFilesChange}
                accept="image/*"
                multiple
                label={t('portfolio.select')}
              />
              <div className="mt-4">
                <label htmlFor="portfolio-caption" className="block text-sm font-medium text-neutral-700 mb-1">{t('portfolio.caption')}</label>
                <input
                  id="portfolio-caption"
                  type="text"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder={t('portfolio.captionPlaceholder')}
                  className="w-full px-4 py-2.5 bg-neutral-50 border border-neutral-200 rounded-xl outline-none focus:border-green-800 transition-all"
                />
              </div>
              {isUploading && (
                <div className="mt-6 flex items-center gap-3 text-green-800 font-medium animate-pulse">
                  <div className="w-5 h-5 border-2 border-green-800 border-t-transparent rounded-full animate-spin"></div>
                  {t('portfolio.uploading')}
                </div>
              )}
              {actionError && (
                <p role="alert" className="mt-4 text-sm text-red-700"><AutoText text={actionError} /></p>
              )}
              <div className="mt-8 flex justify-end gap-3">
                <button
                  onClick={() => setShowUploadModal(false)}
                  className="px-6 py-2.5 text-neutral-600 font-bold hover:bg-neutral-50 rounded-xl transition-colors"
                >
                  {t('common.cancel')}
                </button>
                <button
                  onClick={handleUploadSubmit}
                  disabled={isUploading || pendingFiles.length === 0}
                  className="px-8 py-2.5 bg-green-800 text-white rounded-xl font-bold hover:bg-green-800 shadow-lg shadow-green-800/20 disabled:bg-neutral-300 transition-all"
                >
                  {t('portfolio.save')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
