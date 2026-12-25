/**
 * Saving a job's screening questions (services/screening-questions.ts, 22 Dec
 * 2026): an edit keeps the questions still asked, with the answers applicants
 * gave. Before, every save deleted them all and wrote them again, and the
 * answers cascaded away.
 */
import type { Prisma } from '@prisma/client';
import {
  answersToKeep,
  createScreeningQuestions,
  saveScreeningQuestions,
  type ScreeningQuestionInput,
} from '../screening-questions';

type Row = {
  id: string;
  jobId: string;
  question: string;
  questionType: string;
  options: unknown;
  isRequired: boolean;
  isDealBreaker: boolean;
  idealAnswer: string | null;
  displayOrder: number;
  removedAt: Date | null;
  answers: number;
};

const JOB = 'job-1';
const LIVE = { id: JOB, publishedAt: new Date('2026-12-01T00:00:00Z') };
const DRAFT = { id: JOB, publishedAt: null };

let rows: Row[];
let nextId: number;
const calls: string[] = [];

const row = (id: string, question: string, over: Partial<Row> = {}): Row => ({
  id,
  jobId: JOB,
  question,
  questionType: 'TEXT',
  options: null,
  isRequired: false,
  isDealBreaker: false,
  idealAnswer: null,
  displayOrder: 0,
  removedAt: null,
  answers: 0,
  ...over,
});

/** The few database calls the service makes, over `rows` */
const db = {
  $queryRaw: jest.fn(async () => {
    calls.push('lock');
    return [];
  }),
  screeningQuestion: {
    findMany: jest.fn(async ({ where }: { where: { jobId: string; id?: { in: string[] } } }) => {
      calls.push('read');
      return rows
        .filter((r) => r.jobId === where.jobId && (!where.id || where.id.in.includes(r.id)))
        .sort((a, b) => Number(a.removedAt !== null) - Number(b.removedAt !== null))
        .map((r) => ({ ...r, _count: { answers: r.answers } }));
    }),
    update: jest.fn(async ({ where, data }: { where: { id: string }; data: Partial<Row> }) => {
      Object.assign(rows.find((r) => r.id === where.id)!, data);
    }),
    updateMany: jest.fn(
      async ({ where, data }: { where: { id: { in: string[] } }; data: Partial<Row> }) => {
        for (const r of rows) if (where.id.in.includes(r.id)) Object.assign(r, data);
      }
    ),
    createMany: jest.fn(async ({ data }: { data: Array<Partial<Row>> }) => {
      for (const d of data) {
        rows.push({ ...row(`new-${nextId++}`, ''), ...d });
      }
    }),
    deleteMany: jest.fn(async ({ where }: { where: { id: { in: string[] } } }) => {
      rows = rows.filter((r) => !where.id.in.includes(r.id));
    }),
  },
};
const tx = db as unknown as Prisma.TransactionClient;

const asked = () =>
  rows
    .filter((r) => r.removedAt === null)
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .map((r) => r.question);
const save = (job: { id: string; publishedAt: Date | null }, qs: ScreeningQuestionInput[]) =>
  saveScreeningQuestions(tx, job, qs);

beforeEach(() => {
  rows = [];
  nextId = 1;
  calls.length = 0;
  jest.clearAllMocks();
});

describe('saveScreeningQuestions', () => {
  it('keeps every question, and so its answers, when the form is saved unchanged', async () => {
    rows = [
      row('a', 'Years of React?', { questionType: 'NUMERIC', answers: 3 }),
      row('b', 'Can you join in 30 days?', { questionType: 'YES_NO', displayOrder: 1, answers: 2 }),
    ];
    await save(LIVE, [
      { question: 'Years of React?', questionType: 'NUMERIC', displayOrder: 0 },
      { question: 'Can you join in 30 days?', questionType: 'YES_NO', displayOrder: 1 },
    ]);
    expect(rows.map((r) => [r.id, r.removedAt])).toEqual([
      ['a', null],
      ['b', null],
    ]);
    expect(db.screeningQuestion.deleteMany).not.toHaveBeenCalled();
    expect(db.screeningQuestion.createMany).not.toHaveBeenCalled();
  });

  it('updates what does not change the question, in place', async () => {
    rows = [row('a', 'Years of React?', { questionType: 'NUMERIC', answers: 1 })];
    await save(LIVE, [
      {
        question: '  Years of  react? ',
        questionType: 'NUMERIC',
        isRequired: true,
        isDealBreaker: true,
        idealAnswer: '3',
      },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 'a', isRequired: true, isDealBreaker: true });
    expect(rows[0]!.idealAnswer).toBe('3');
  });

  it('follows a new order', async () => {
    rows = [row('a', 'One?', { answers: 1 }), row('b', 'Two?', { displayOrder: 1, answers: 1 })];
    await save(LIVE, [
      { question: 'Two?', displayOrder: 0 },
      { question: 'One?', displayOrder: 1 },
    ]);
    expect(asked()).toEqual(['Two?', 'One?']);
    expect(rows.map((r) => r.id).sort()).toEqual(['a', 'b']);
  });

  it('numbers the questions as listed when two share a number', async () => {
    rows = [row('b', 'Two?', { displayOrder: 1 }), row('c', 'Three?', { displayOrder: 2 })];
    // The form numbers one added after a removal like the last one
    await save(LIVE, [
      { question: 'Two?', displayOrder: 1 },
      { question: 'Three?', displayOrder: 2 },
      { question: 'Four?', displayOrder: 2 },
    ]);
    expect(asked()).toEqual(['Two?', 'Three?', 'Four?']);
    expect(rows.map((r) => r.displayOrder).sort()).toEqual([0, 1, 2]);
  });

  it('keeps a reworded question for those who answered it, and asks the new one', async () => {
    rows = [row('a', 'Years of React?', { answers: 2 })];
    await save(LIVE, [{ question: 'Years of React and TypeScript?' }]);
    expect(rows.find((r) => r.id === 'a')!.removedAt).toBeInstanceOf(Date);
    expect(rows.find((r) => r.id === 'a')!.question).toBe('Years of React?');
    expect(asked()).toEqual(['Years of React and TypeScript?']);
  });

  it('counts another kind of answer, or other choices, as another question', async () => {
    const choices = { questionType: 'MULTIPLE_CHOICE', options: ['Pune', 'Delhi'], answers: 1 };
    rows = [row('a', 'Where?', choices), row('b', 'Shift?', { answers: 1 })];
    await save(LIVE, [
      { question: 'Where?', questionType: 'MULTIPLE_CHOICE', options: ['Pune', 'Mumbai'] },
      { question: 'Shift?', questionType: 'YES_NO' },
    ]);
    expect(rows.filter((r) => r.removedAt).map((r) => r.id)).toEqual(['a', 'b']);
    expect(asked()).toEqual(['Where?', 'Shift?']);
  });

  it('stops asking a removed question on a job that was live, answered or not', async () => {
    rows = [row('a', 'One?', { answers: 1 }), row('b', 'Two?', { displayOrder: 1 })];
    await save(LIVE, []);
    expect(asked()).toEqual([]);
    // 'b' stays for an application form open since before the edit
    expect(rows.map((r) => r.id)).toEqual(['a', 'b']);
    expect(rows.every((r) => r.removedAt instanceof Date)).toBe(true);
  });

  it('brings a question back with the answers it had', async () => {
    rows = [row('a', 'One?', { answers: 4, removedAt: new Date('2026-12-10T00:00:00Z') })];
    await save(LIVE, [{ question: 'One?' }]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 'a', removedAt: null });
  });

  it('pairs questions asked twice one by one', async () => {
    rows = [row('a', 'Why us?', { answers: 1 }), row('b', 'Why us?', { displayOrder: 1 })];
    await save(LIVE, [{ question: 'Why us?' }, { question: 'Why us?' }, { question: 'Why us?' }]);
    expect(rows.map((r) => r.id)).toEqual(['a', 'b', 'new-1']);
    expect(rows.every((r) => r.removedAt === null)).toBe(true);
  });

  it('deletes a draft’s unanswered questions for good', async () => {
    rows = [row('a', 'One?'), row('b', 'Two?', { displayOrder: 1, answers: 1 })];
    await save(DRAFT, [{ question: 'Three?' }]);
    expect(rows.map((r) => r.id)).toEqual(['b', 'new-1']);
    expect(rows.find((r) => r.id === 'b')!.removedAt).toBeInstanceOf(Date);
  });

  it('takes the job’s lock before it reads, so two saves never add the same question twice', async () => {
    await save(LIVE, [{ question: 'One?' }]);
    expect(calls.slice(0, 2)).toEqual(['lock', 'read']);
  });
});

describe('createScreeningQuestions', () => {
  it('writes a new job’s questions in order, and nothing for none', async () => {
    await createScreeningQuestions(tx, JOB, [
      { question: 'One?' },
      { question: 'Two?', questionType: 'YES_NO', isRequired: true },
    ]);
    expect(asked()).toEqual(['One?', 'Two?']);
    expect(rows[1]).toMatchObject({ jobId: JOB, questionType: 'YES_NO', isRequired: true });
    db.screeningQuestion.createMany.mockClear();
    await createScreeningQuestions(tx, JOB, []);
    expect(db.screeningQuestion.createMany).not.toHaveBeenCalled();
  });
});

describe('answersToKeep', () => {
  it('keeps one answer for each question of the job, removed ones included', async () => {
    rows = [
      row('a', 'One?'),
      row('b', 'Two?', { removedAt: new Date() }),
      { ...row('x', 'Another job’s?'), jobId: 'job-2' },
    ];
    const kept = await answersToKeep(tx, JOB, [
      { questionId: 'a', answer: 'first' },
      { questionId: 'a', answer: 'second' },
      { questionId: 'b', answer: 'was asked' },
      { questionId: 'x', answer: 'not ours' },
      { questionId: 'gone', answer: 'unknown' },
    ]);
    expect(kept).toEqual([
      { questionId: 'a', answer: 'second' },
      { questionId: 'b', answer: 'was asked' },
    ]);
  });

  it('asks the database nothing without answers', async () => {
    expect(await answersToKeep(tx, JOB, undefined)).toEqual([]);
    expect(await answersToKeep(tx, JOB, [])).toEqual([]);
    expect(db.screeningQuestion.findMany).not.toHaveBeenCalled();
  });
});
