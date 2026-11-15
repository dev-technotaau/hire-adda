import { choiceItemsByKey } from '../whatsapp-flow-lists.service';
import type { FlowScreenReply } from './types';

/**
 * Forms built on the Flows page that read choice lists from our endpoint (the
 * builder writes them: `data_api_version` 3.0, a list as `${data.list_<key>}`,
 * and a button that asks the endpoint for the next screen with `__next`).
 *
 * The endpoint's part is small and general: hand a screen its lists, and carry
 * the answers the customer gave on to the screen the button names. The design
 * is the one stored with the flow, so nothing per form is written in code.
 */

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const LIST_REF = /^\$\{data\.list_([a-z][a-z_]{0,39})\}$/;

/** Whether a design is one the builder wrote to read lists from our endpoint */
export function isBuilderEndpointDesign(design: unknown): design is Json {
  if (!isObj(design) || design.data_api_version !== '3.0' || !Array.isArray(design.screens)) {
    return false;
  }
  return JSON.stringify(design).includes('"${data.list_');
}

function screensOf(design: Json): Json[] {
  return (design.screens as unknown[]).filter(isObj);
}

/** The list keys a screen reads, from its components' data sources */
function listKeysOf(screen: Json): string[] {
  const keys = new Set<string>();
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!isObj(node)) return;
    const src = node['data-source'];
    if (typeof src === 'string') {
      const m = LIST_REF.exec(src);
      if (m) keys.add(m[1]);
    }
    Object.values(node).forEach(walk);
  };
  walk(screen.layout);
  return [...keys];
}

async function screenReply(screen: Json, carried: Json): Promise<FlowScreenReply> {
  const keys = listKeysOf(screen);
  const lists = await choiceItemsByKey(keys);
  const declared = isObj(screen.data) ? Object.keys(screen.data) : [];
  const data: Json = {};
  // Only what the screen declares: answers carried on, and its lists
  for (const name of declared) {
    if (name.startsWith('list_')) {
      const items = lists.get(name.slice(5)) ?? [];
      data[name] = items.length ? items : [{ id: 'none', title: 'Nothing to choose yet' }];
    } else if (name in carried) {
      data[name] = carried[name];
    }
  }
  return { screen: String(screen.id), data } as FlowScreenReply;
}

/** The form opened: its first screen, with its lists */
export async function builderInit(design: Json): Promise<FlowScreenReply> {
  const first = screensOf(design)[0];
  return screenReply(first, {});
}

/**
 * A screen's button asked for the next one: the screen it names (one its
 * routing allows), with the answers so far and that screen's lists.
 */
export async function builderExchange(
  design: Json,
  from: string,
  data: Json
): Promise<FlowScreenReply> {
  const screens = screensOf(design);
  const to = typeof data.__next === 'string' ? data.__next : '';
  const routing = isObj(design.routing_model) ? design.routing_model : {};
  const allowed = Array.isArray(routing[from]) ? (routing[from] as unknown[]).map(String) : [];
  const next = screens.find((s) => s.id === to);
  if (!next || !allowed.includes(to)) {
    // A design that names no allowed screen: start the form again
    return builderInit(design);
  }
  const { __next: _n, ...carried } = data;
  void _n;
  return screenReply(next, carried);
}
