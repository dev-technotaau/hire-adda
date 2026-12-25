import { Prisma, ScreeningQuestionType } from '@prisma/client';

/**
 * A job's screening questions, saved so the answers applicants gave stay
 * (22 Dec 2026).
 *
 * Saving any change to a posted job deleted every question and wrote the list
 * again, and the answers went with the questions (they cascade). Now an edit
 * keeps each question the form still has, with its answers. A question that
 * was reworded or taken out isn't asked any more (`removedAt`), but the ones
 * already answered stay as they were asked, for the applications that answered
 * them.
 *
 * Every query for the questions a job asks takes `ASKED_NOW`. An
 * application's answers bring their question whatever its state.
 */

/** The questions a job asks now, not the ones an edit took out. */
export const ASKED_NOW = { removedAt: null } satisfies Prisma.ScreeningQuestionWhereInput;

export interface ScreeningQuestionInput {
  question: string;
  questionType?: ScreeningQuestionType;
  isRequired?: boolean;
  isDealBreaker?: boolean;
  options?: string[];
  idealAnswer?: string;
  displayOrder?: number;
}

export interface ScreeningAnswerInput {
  questionId: string;
  answer: string;
}

/**
 * The rows for the form's questions, numbered 0, 1, 2… in its order: by
 * `displayOrder`, and as listed where two share one (the form can number two
 * the same after one is removed and another added).
 */
function rowsOf(questions: ScreeningQuestionInput[]) {
  return questions
    .map((q, i) => ({ q, i }))
    .sort((a, b) => (a.q.displayOrder ?? a.i) - (b.q.displayOrder ?? b.i) || a.i - b.i)
    .map(({ q }, position) => ({
      question: q.question,
      questionType: q.questionType || ScreeningQuestionType.TEXT,
      isRequired: q.isRequired ?? false,
      isDealBreaker: q.isDealBreaker ?? false,
      options: q.options?.length ? q.options : Prisma.DbNull,
      idealAnswer: q.idealAnswer ?? null,
      displayOrder: position,
    }));
}

/**
 * What a candidate is asked: the words, the kind of answer, and the choices
 * of a multiple-choice question. Two questions with the same are the same
 * question. Whether it's required, its ideal answer and its place in the list
 * can change without asking anything new.
 */
function askedOf(q: {
  question: string;
  questionType: ScreeningQuestionType;
  options: unknown;
}): string {
  const choices =
    q.questionType === ScreeningQuestionType.MULTIPLE_CHOICE && Array.isArray(q.options)
      ? q.options.map((o) => String(o).trim())
      : [];
  const words = q.question.trim().replace(/\s+/g, ' ').toLowerCase();
  return JSON.stringify([words, q.questionType, choices]);
}

/** Write a new job's questions. */
export async function createScreeningQuestions(
  db: Prisma.TransactionClient,
  jobId: string,
  questions: ScreeningQuestionInput[]
): Promise<void> {
  if (questions.length === 0) return;
  await db.screeningQuestion.createMany({
    data: rowsOf(questions).map((row) => ({ jobId, ...row })),
  });
}

/**
 * Save the questions of a job being edited, in the edit's own transaction:
 *  - one the job has already is updated in place and keeps its answers, and
 *    one an earlier edit took out comes back with the answers it had;
 *  - a new or reworded one is added;
 *  - one no longer in the list isn't asked any more. Its row stays, for the
 *    answers it has and for an application form open since before the edit,
 *    unless the job was never live and nobody answered it.
 */
export async function saveScreeningQuestions(
  db: Prisma.TransactionClient,
  job: { id: string; publishedAt: Date | null },
  questions: ScreeningQuestionInput[]
): Promise<void> {
  // One save of a job's questions at a time: two at once would each add theirs
  await db.$queryRaw`SELECT "id" FROM "JobPost" WHERE "id" = ${job.id} FOR UPDATE`;
  const existing = await db.screeningQuestion.findMany({
    where: { jobId: job.id },
    // The ones asked now first, then the last taken out
    orderBy: [
      { removedAt: { sort: 'desc', nulls: 'first' } },
      { displayOrder: 'asc' },
      { createdAt: 'asc' },
    ],
    select: {
      id: true,
      question: true,
      questionType: true,
      options: true,
      removedAt: true,
      _count: { select: { answers: true } },
    },
  });
  const waiting = new Map<string, typeof existing>();
  for (const row of existing) {
    const asked = askedOf(row);
    waiting.set(asked, [...(waiting.get(asked) ?? []), row]);
  }

  const added: Prisma.ScreeningQuestionCreateManyInput[] = [];
  const kept = new Set<string>();
  for (const row of rowsOf(questions)) {
    const same = waiting.get(askedOf(row))?.shift();
    if (!same) {
      added.push({ jobId: job.id, ...row });
      continue;
    }
    kept.add(same.id);
    await db.screeningQuestion.update({
      where: { id: same.id },
      data: { ...row, removedAt: null },
    });
  }
  if (added.length > 0) await db.screeningQuestion.createMany({ data: added });

  const gone = existing.filter((row) => row.removedAt === null && !kept.has(row.id));
  const unused = job.publishedAt ? [] : gone.filter((row) => row._count.answers === 0);
  if (unused.length > 0) {
    await db.screeningQuestion.deleteMany({ where: { id: { in: unused.map((row) => row.id) } } });
  }
  const retired = gone.filter((row) => !unused.includes(row));
  if (retired.length > 0) {
    await db.screeningQuestion.updateMany({
      where: { id: { in: retired.map((row) => row.id) } },
      data: { removedAt: new Date() },
    });
  }
}

/**
 * The answers to keep with an application: one for each question of this job,
 * among them one taken out while the candidate was filling in the form. An
 * answer to any other id is left out: it would refuse the whole application.
 */
export async function answersToKeep(
  db: Pick<Prisma.TransactionClient, 'screeningQuestion'>,
  jobId: string,
  answers: ScreeningAnswerInput[] | undefined
): Promise<ScreeningAnswerInput[]> {
  if (!answers?.length) return [];
  const byQuestion = new Map(answers.map((a) => [a.questionId, a.answer]));
  const known = await db.screeningQuestion.findMany({
    where: { jobId, id: { in: [...byQuestion.keys()] } },
    select: { id: true },
  });
  return known.map(({ id }) => ({ questionId: id, answer: byQuestion.get(id)! }));
}
