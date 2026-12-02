'use strict';
/*
 * Интервальное повторение (вариант алгоритма SM-2).
 * Оценки: 1 — «Снова», 2 — «Трудно», 3 — «Хорошо», 4 — «Легко».
 */

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const MAX_DAYS = 365;
const RELEARN_MS = 10 * MIN;

/**
 * prev: { ease, interval_days, reps, lapses } | null
 * Возвращает новое состояние карточки и момент следующего повтора (due, мс).
 */
function schedule(prev, grade, t = Date.now()) {
  let ease = prev ? prev.ease : 2.5;
  let interval = prev ? prev.interval_days : 0;
  let reps = prev ? prev.reps : 0;
  let lapses = prev ? prev.lapses : 0;
  grade = Math.max(1, Math.min(4, Math.round(Number(grade)) || 1));

  if (grade === 1) {
    if (reps > 0) lapses++;
    reps = 0;
    ease = Math.max(1.3, ease - 0.2);
    interval = 0;
    return { ease, interval_days: interval, reps, lapses, due: t + RELEARN_MS };
  }

  if (reps === 0) interval = [0, 0, 1, 1, 4][grade];
  else if (reps === 1) interval = [0, 0, 2, 3, 6][grade];
  else interval = interval * (grade === 2 ? 1.2 : grade === 3 ? ease : ease * 1.3);

  if (grade === 2) ease = Math.max(1.3, ease - 0.15);
  if (grade === 4) ease = Math.min(3.5, ease + 0.15);
  interval = Math.min(MAX_DAYS, Math.max(1, Math.round(interval)));
  reps++;
  return { ease, interval_days: interval, reps, lapses, due: t + interval * DAY };
}

/** Через сколько миллисекунд будет следующий повтор для каждой из четырёх оценок. */
function preview(prev, t = Date.now()) {
  return [1, 2, 3, 4].map((g) => schedule(prev, g, t).due - t);
}

module.exports = { schedule, preview, DAY };
