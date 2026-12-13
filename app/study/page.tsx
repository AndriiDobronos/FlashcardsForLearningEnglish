"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type TouchEvent } from "react";
import Link from "next/link";
import { applyReview, isDue } from "@/lib/scheduler";
import { loadProgress, mergeProgress, saveProgress, seedCards, type Direction, type Progress } from "@/lib/data";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";
import { loadRemoteProgress, syncReview } from "@/lib/progress-sync";
import { loadCatalog } from "@/lib/catalog";
import { buildSessionQueue, insertForLater, isCompletedToday, nextDirection, SESSION_TARGET } from "@/lib/session-planner";
import { loadActiveThemeIds } from "@/lib/theme-preferences";

export default function StudyPage() {
  const [cards, setCards] = useState(seedCards);
  const [progress, setProgress] = useState<Progress[]>([]);
  const [shownCount, setShownCount] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const [isAdvancing, setIsAdvancing] = useState(false);
  const [swipeDirection, setSwipeDirection] = useState<"left" | "right" | null>(null);
  const [showIntro, setShowIntro] = useState(true);
  const transitionLock = useRef(false);
  const touchStartX = useRef<number | null>(null);
  const suppressClick = useRef(false);
  const card = useMemo(() => cards[0] ?? seedCards[0], [cards]);
  const direction: Direction = nextDirection(progress, card.id);

  useEffect(() => {
    const timer = window.setTimeout(() => setShowIntro(false), 2000);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    let active = true;
    const initialize = async () => {
      const local = loadProgress();
      let availableProgress = local;
      const supabase = getSupabaseBrowserClient();
      if (supabase) {
        const { data } = await supabase.auth.getUser();
        if (data.user) {
          try {
            const remote = await loadRemoteProgress(data.user.id);
            if (remote.length) {
              availableProgress = mergeProgress(local, remote);
              saveProgress(availableProgress);
            }
          } catch (error) {
            console.error("Remote progress load failed", error);
          }
        }
      }

      const { themes, cards: catalogCards } = await loadCatalog();
      const activeThemeIds = await loadActiveThemeIds(themes.map((theme) => theme.id));
      const themedCards = catalogCards.filter((item) => activeThemeIds.includes(item.theme));
      const dueCards = themedCards.filter((item) => {
        const itemProgress = availableProgress.filter((entry) => entry.cardId === item.id);
        return itemProgress.length === 0 || itemProgress.some((entry) => !entry.learned && isDue(entry));
      });
      const queue = buildSessionQueue(dueCards.length ? dueCards : themedCards, availableProgress);
      if (active) {
        setProgress(availableProgress);
        setCards(queue);
      }
    };
    void initialize();
    return () => { active = false; };
  }, []);

  const speakEnglish = useCallback(() => {
    if (typeof window !== "undefined") {
      const utterance = new SpeechSynthesisUtterance(card.en);
      utterance.lang = "en-US";
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utterance);
    }
  }, [card.en]);

  const englishVisible = (direction === "en-uk" && !flipped) || (direction === "uk-en" && flipped);
  const displayText = flipped ? (direction === "en-uk" ? card.uk : card.en) : (direction === "en-uk" ? card.en : card.uk);
  const displayWordCount = displayText.trim().split(/\s+/).filter(Boolean).length;
  const compactWord = displayText.trim().length > 24 || displayWordCount > 4;

  useEffect(() => {
    if (!englishVisible) return;
    const timer = window.setTimeout(speakEnglish, 120);
    return () => window.clearTimeout(timer);
  }, [card.id, englishVisible, speakEnglish]);

  const review = async (known: boolean) => {
    if (!cards.length || shownCount >= SESSION_TARGET) return;
    setIsAdvancing(true);
    setFlipped(false);
    const current = progress.find((item) => item.cardId === card.id && item.direction === direction);
    const next = applyReview(current, card.id, direction, known);
    const updated = [...progress.filter((item) => !(item.cardId === card.id && item.direction === direction)), next];
    const completedToday = isCompletedToday(updated, card.id);
    next.learned = completedToday;
    setProgress(updated);
    saveProgress(updated);

    const remaining = cards.slice(1).filter((item) => item.id !== card.id);
    const nextQueue = completedToday || shownCount + 1 >= SESSION_TARGET
      ? remaining
      : insertForLater(remaining, card);
    setCards(nextQueue);
    setShownCount((count) => count + 1);
    setIsAdvancing(false);
    setSwipeDirection(null);
    transitionLock.current = false;

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setSyncMessage("Локальний режим: Supabase не підключено");
      setIsAdvancing(false);
      setSwipeDirection(null);
      transitionLock.current = false;
      return;
    }
    const { data, error: authError } = await supabase.auth.getUser();
    if (authError || !data.user) {
      setSyncMessage("Увійдіть через email, щоб синхронізувати прогрес");
      setIsAdvancing(false);
      setSwipeDirection(null);
      transitionLock.current = false;
      return;
    }
    try {
      await syncReview(data.user.id, card.id, direction, known, next);
      setSyncMessage("");
    } catch (error) {
      console.error("Supabase progress sync failed", error);
      const details = typeof error === "object" && error !== null && "message" in error ? String(error.message) : "Невідома помилка Supabase";
      const code = typeof error === "object" && error !== null && "code" in error ? ` [код ${String(error.code)}]` : "";
      setSyncMessage(`Помилка синхронізації: ${details}${code}`);
    } finally {
      setIsAdvancing(false);
      setSwipeDirection(null);
      transitionLock.current = false;
    }
  };

  const triggerReview = (known: boolean) => {
    if (transitionLock.current || isAdvancing) return;
    transitionLock.current = true;
    setSwipeDirection(known ? "right" : "left");
    window.setTimeout(() => { void review(known); }, 365);
  };

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    touchStartX.current = event.changedTouches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>) => {
    if (touchStartX.current === null || !flipped) return;
    const delta = (event.changedTouches[0]?.clientX ?? touchStartX.current) - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) < 60) return;
    suppressClick.current = true;
    triggerReview(delta > 0);
  };

  if (!cards.length || shownCount >= SESSION_TARGET) {
    return <div className="study-layout"><div className="eyebrow">Сесію завершено</div><h2>Усі заплановані повторення виконані 🎉</h2><p>Сьогодні виконано {shownCount} із приблизно {SESSION_TARGET} показів. Повернися завтра, щоб продовжити.</p><Link href="/" className="button">До прогресу</Link></div>;
  }

  const flipCard = () => {
    if (isAdvancing) return;
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    setFlipped((value) => !value);
  };

  return (
    <div className="study-layout study-page-content">
      <div className="eyebrow">Сесія на сьогодні</div>
      <div className="study-stage">
        {showIntro ? <div className="study-intro" aria-live="polite">Тримай ритм</div> : <div className="flashcard-deck">
          <div className="deck-card deck-card-back deck-card-1" aria-hidden="true" />
          <div className="deck-card deck-card-back deck-card-2" aria-hidden="true" />
          <div className="deck-card deck-card-back deck-card-3" aria-hidden="true" />
          <div className={`flashcard${swipeDirection ? ` swipe-${swipeDirection}` : ""}`} onClick={flipCard} onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
            <div className="emoji" aria-hidden="true">{card.emoji}</div>
            <div className={`word${compactWord ? " compact" : ""}`}>{displayText}</div>
            {englishVisible && <div className="hint">{card.example}</div>}
            {englishVisible && <button type="button" className="repeat-speech" onClick={(event) => { event.stopPropagation(); speakEnglish(); }} aria-label="Прослухати англійською ще раз">🔊</button>}
            {flipped && <div className="desktop-card-actions" onClick={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()} onMouseDown={(event) => event.stopPropagation()} onTouchStart={(event) => event.stopPropagation()}>
              <button className="card-chevron left" type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); triggerReview(false); }} aria-label="Ще не знаю">‹</button>
              <button className="card-chevron right" type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); triggerReview(true); }} aria-label="Знаю">›</button>
            </div>}
          </div>
        </div>}
      </div>
      {!showIntro && syncMessage && <p role="status" className="study-sync-message">{syncMessage}</p>}
      {!showIntro && <div className="mobile-actions">{flipped && <><button className="swipe no" onClick={() => triggerReview(false)} aria-label="Ще не знаю">←</button><button className="swipe yes" onClick={() => triggerReview(true)} aria-label="Знаю">→</button></>}</div>}
      <Link href="/" className="eyebrow">← До прогресу</Link>
    </div>
  );
}
