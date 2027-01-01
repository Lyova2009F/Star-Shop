import { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  PenLine,
  Send,
  Star,
} from 'lucide-react';
import type { StoreSettings } from '../../shared/types.ts';
import { submitReview } from '../lib/firestoreStore.ts';

interface ReviewsViewProps {
  settings: StoreSettings;
  onBack: () => void;
  onGoBuy: () => void;
}

function openExternalUrl(url: string): boolean {
  try {
    const w = window as unknown as {
      Telegram?: { WebApp?: { openTelegramLink?: (u: string) => void; openLink?: (u: string) => void } };
    };
    if (/^https?:\/\/(t\.me|telegram\.me)\//i.test(url) && w.Telegram?.WebApp?.openTelegramLink) {
      w.Telegram.WebApp.openTelegramLink(url);
      return true;
    }
    if (w.Telegram?.WebApp?.openLink) {
      w.Telegram.WebApp.openLink(url);
      return true;
    }
  } catch {
    // fall back to anchor
  }
  return false;
}

export function ReviewsView({ settings, onBack, onGoBuy }: ReviewsViewProps) {
  const [showForm, setShowForm] = useState(false);
  const [author, setAuthor] = useState('');
  const [rating, setRating] = useState(5);
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reviewsUrl = (settings.reviewsUrl || '').trim();
  const hasUrl = /^https?:\/\/.+/i.test(reviewsUrl);

  const handleOpenReviews = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!hasUrl) {
      e.preventDefault();
      setError('Ссылка на отзывы пока не добавлена администратором.');
      return;
    }
    if (openExternalUrl(reviewsUrl)) {
      e.preventDefault();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (text.trim().length < 3) {
      setError('Напишите хотя бы пару слов (от 3 символов)');
      return;
    }
    setSubmitting(true);
    try {
      await submitReview(author, rating, text);
      setSubmitted(true);
      setAuthor('');
      setRating(5);
      setText('');
    } catch (err) {
      setError(
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : 'Не удалось отправить отзыв. Попробуйте ещё раз.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-md w-full mx-auto min-h-full flex flex-col justify-start sm:justify-center px-4 py-4 sm:py-6 gap-4 animate-soft-fade-up">
      <div className="flex items-center justify-between gap-4 shrink-0">
        <button
          type="button"
          onClick={onBack}
          className="h-9 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/10 text-slate-200 text-sm font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Назад</span>
        </button>
        <h1 className="font-display text-lg font-bold text-white tracking-[-0.02em]">
          Отзывы
        </h1>
        <div className="w-16" aria-hidden="true" />
      </div>

      <div className="rounded-2xl bg-[#1A2133]/80 backdrop-blur-xl border border-white/10 overflow-hidden shadow-[0_24px_60px_-28px_rgba(0,0,0,0.65)]">
        <div className="px-5 pt-5 pb-4 text-center space-y-2.5 bg-gradient-to-b from-amber-300/[0.06] to-transparent">
          <div className="relative w-12 h-12 mx-auto flex items-center justify-center">
            <div
              aria-hidden="true"
              className="absolute inset-0 rounded-full blur-lg bg-amber-300/25"
            />
            <div className="relative w-12 h-12 rounded-full bg-amber-300/12 border border-amber-200/30 flex items-center justify-center text-[#F5C451]">
              <Star className="w-5 h-5 fill-[#F5C451]" />
            </div>
          </div>

          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-white tracking-[-0.02em]">
              Мнения покупателей
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Посмотрите отзывы о покупках или оставьте свой — мы передадим его администратору.
            </p>
          </div>
        </div>

        <div className="px-4 pb-4 space-y-2.5">
          {error && (
            <div className="flex items-start gap-2 px-3.5 py-2.5 rounded-xl bg-rose-500/12 border border-rose-400/25 text-rose-200 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Two primary buttons */}
          <a
            href={hasUrl ? reviewsUrl : '#'}
            target="_blank"
            rel="noreferrer"
            onClick={handleOpenReviews}
            className={`w-full h-12 px-5 rounded-full text-sm font-bold inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap cursor-pointer ${
              hasUrl
                ? 'bg-[#E5B94C] hover:bg-[#ECC766] active:scale-[0.99] text-slate-950 shadow-[0_10px_24px_-12px_rgba(229,185,76,0.65)]'
                : 'bg-white/[0.08] border border-white/10 text-slate-300'
            }`}
          >
            <ExternalLink className="w-4 h-4" />
            <span>Перейти к отзывам</span>
          </a>

          <button
            type="button"
            onClick={() => {
              setShowForm((prev) => !prev);
              setSubmitted(false);
              setError(null);
            }}
            className="w-full h-11 px-5 rounded-full bg-white/[0.07] hover:bg-white/[0.12] border border-white/12 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <PenLine className="w-4 h-4 text-amber-200" />
            <span>{showForm ? 'Скрыть форму' : 'Написать отзыв'}</span>
          </button>

          {showForm && !submitted && (
            <form
              onSubmit={handleSubmit}
              className="mt-2 p-4 rounded-xl bg-black/25 border border-white/10 space-y-3"
            >
              <div className="space-y-1">
                <div className="text-[11px] text-slate-400">Оценка</div>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setRating(num)}
                      aria-label={`${num} из 5`}
                      className="p-1 cursor-pointer transition-transform active:scale-90"
                    >
                      <Star
                        className={`w-6 h-6 transition-colors ${
                          num <= rating
                            ? 'text-[#F5C451] fill-[#F5C451]'
                            : 'text-slate-600'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>

              <input
                type="text"
                maxLength={48}
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                placeholder="Имя или @username (необязательно)"
                className="w-full h-10 px-3.5 rounded-xl bg-white/[0.05] border border-white/10 focus:border-amber-300/60 focus:outline-none text-xs sm:text-sm text-white"
              />

              <textarea
                rows={4}
                maxLength={800}
                required
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setError(null);
                }}
                placeholder="Напишите, как прошла покупка…"
                className="w-full p-3 rounded-xl bg-white/[0.05] border border-white/10 focus:border-amber-300/60 focus:outline-none text-xs sm:text-sm text-white resize-none"
              />

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-full bg-[#E5B94C] hover:bg-[#ECC766] disabled:opacity-60 text-slate-950 text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>{submitting ? 'Отправка…' : 'Отправить отзыв'}</span>
              </button>
            </form>
          )}

          {submitted && (
            <div className="mt-2 p-4 rounded-xl bg-emerald-500/12 border border-emerald-400/25 text-center space-y-1.5">
              <CheckCircle2 className="w-6 h-6 text-emerald-300 mx-auto" />
              <div className="text-sm font-semibold text-emerald-100">Спасибо за отзыв!</div>
              <p className="text-xs text-emerald-200/80">
                Отзыв отправлен администратору.
              </p>
            </div>
          )}
        </div>

        <div className="pb-3.5 text-center">
          <button
            type="button"
            onClick={onGoBuy}
            className="text-xs text-slate-400 hover:text-white transition-colors cursor-pointer py-1 px-3"
          >
            Вернуться к ценам
          </button>
        </div>
      </div>
    </div>
  );
}
