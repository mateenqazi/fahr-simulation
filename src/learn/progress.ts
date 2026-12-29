const KEY = 'fahrsimulation-quiz';

/** What somebody has answered. It stays apart from the drives: a right answer is not a good drive. */
export interface QuizProgress { answers: Record<string, { right: number; wrong: number }>; looks: Record<string, number> }

export function readQuiz(): QuizProgress {
  const clean: QuizProgress = { answers: {}, looks: {} };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<QuizProgress> | null;
    for (const [id, a] of Object.entries(saved?.answers ?? {})) if (Number.isInteger(a?.right) && Number.isInteger(a?.wrong)) clean.answers[id] = { right: a.right, wrong: a.wrong };
    for (const [id, n] of Object.entries(saved?.looks ?? {})) if (Number.isInteger(n)) clean.looks[id] = n;
  } catch { /* Damaged or no storage: from the beginning */ }
  return clean;
}
const write = (progress: QuizProgress) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(progress));
  } catch { /* For this visit only */ }
};
export function noteAnswer(id: string, isRight: boolean) {
  const progress = readQuiz();
  const a = (progress.answers[id] ??= { right: 0, wrong: 0 });
  if (isRight) a.right++;
  else a.wrong++;
  write(progress);
}
export function noteLooks(id: string) {
  const progress = readQuiz();
  progress.looks[id] = (progress.looks[id] ?? 0) + 1;
  write(progress);
}
/** Questions never seen come first, then those with mistakes. Within a group, the order stays as it is written. */
export function inOrder<T extends { id: string }>(questions: readonly T[], { answers }: QuizProgress): T[] {
  const rank = ({ id }: T) => (!answers[id] ? 0 : answers[id].wrong >= answers[id].right ? 1 : 2);
  return [...questions].sort((a, b) => rank(a) - rank(b));
}
