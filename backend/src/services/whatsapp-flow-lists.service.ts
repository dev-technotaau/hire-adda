import { Prisma } from '@prisma/client';
import type { WaFlowChoiceList } from '@prisma/client';
import { prisma } from '../config/prisma';
import { AppError } from '../middleware/error';

/**
 * Choice lists for WhatsApp Flows built on the Flows page: a dropdown, single
 * choice, checkboxes or chips can take its choices from one, and our Flow
 * endpoint hands the list over when the customer opens that screen, so the
 * choices stay current without editing and publishing the form again.
 */

export interface ChoiceItem {
  id: string;
  title: string;
  description?: string;
}

/** Letters and _: the design reads it as ${data.list_<key>} */
export const LIST_KEY_RE = /^[a-z][a-z_]{0,39}$/;
const ITEMS_MAX = 200;
const TITLE_MAX = 30;
const DESCRIPTION_MAX = 300;

function cleanItems(raw: unknown): ChoiceItem[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new AppError('A list needs at least one choice', 400, 'WA_FLOW_LIST_ITEMS');
  }
  if (raw.length > ITEMS_MAX) {
    throw new AppError(`At most ${ITEMS_MAX} choices`, 400, 'WA_FLOW_LIST_ITEMS');
  }
  const ids = new Set<string>();
  return raw.map((r, i) => {
    const item = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
    const title = String(item.title ?? '').trim();
    const id = String(item.id ?? '').trim() || title.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    if (!title || title.length > TITLE_MAX) {
      throw new AppError(
        `Choice ${i + 1}: a title of 1 to ${TITLE_MAX} characters`,
        400,
        'WA_FLOW_LIST_ITEMS'
      );
    }
    if (!id || id.length > 80 || ids.has(id)) {
      throw new AppError(
        `Choice ${i + 1}: its id is empty or used twice`,
        400,
        'WA_FLOW_LIST_ITEMS'
      );
    }
    ids.add(id);
    const description = String(item.description ?? '').trim();
    if (description.length > DESCRIPTION_MAX) {
      throw new AppError(
        `Choice ${i + 1}: the description is ${DESCRIPTION_MAX} characters at most`,
        400,
        'WA_FLOW_LIST_ITEMS'
      );
    }
    return { id, title, ...(description ? { description } : {}) };
  });
}

export function listChoiceLists(): Promise<WaFlowChoiceList[]> {
  return prisma.waFlowChoiceList.findMany({ orderBy: { name: 'asc' } });
}

export async function createChoiceList(input: {
  key: string;
  name: string;
  items: unknown;
}): Promise<WaFlowChoiceList> {
  const key = input.key.trim().toLowerCase();
  if (!LIST_KEY_RE.test(key)) {
    throw new AppError(
      'The key takes lower-case letters and _ (40 at most)',
      400,
      'WA_FLOW_LIST_KEY'
    );
  }
  try {
    return await prisma.waFlowChoiceList.create({
      data: {
        key,
        name: input.name.trim().slice(0, 80) || key,
        items: cleanItems(input.items) as unknown as Prisma.InputJsonValue,
      },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      throw new AppError(`A list with the key "${key}" exists`, 409, 'WA_FLOW_LIST_KEY_TAKEN');
    }
    throw e;
  }
}

/** The key never changes (published forms name it) */
export async function updateChoiceList(
  id: string,
  input: { name?: string; items?: unknown }
): Promise<WaFlowChoiceList> {
  const existing = await prisma.waFlowChoiceList.findUnique({ where: { id } });
  if (!existing) throw new AppError('List not found', 404, 'WA_FLOW_LIST_NOT_FOUND');
  return prisma.waFlowChoiceList.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name.trim().slice(0, 80) || existing.key } : {}),
      ...(input.items !== undefined
        ? { items: cleanItems(input.items) as unknown as Prisma.InputJsonValue }
        : {}),
    },
  });
}

export async function deleteChoiceList(id: string): Promise<{ id: string }> {
  const existing = await prisma.waFlowChoiceList.findUnique({ where: { id } });
  if (!existing) throw new AppError('List not found', 404, 'WA_FLOW_LIST_NOT_FOUND');
  await prisma.waFlowChoiceList.delete({ where: { id } });
  return { id };
}

/** The lists by key (a form's screen asks for several at once) */
export async function choiceItemsByKey(keys: string[]): Promise<Map<string, ChoiceItem[]>> {
  if (keys.length === 0) return new Map();
  const rows = await prisma.waFlowChoiceList.findMany({ where: { key: { in: keys } } });
  return new Map(
    rows.map((r) => [r.key, (Array.isArray(r.items) ? r.items : []) as unknown as ChoiceItem[]])
  );
}
