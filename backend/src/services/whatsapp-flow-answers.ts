/**
 * A WhatsApp Flow submission as people read it: each answer under the label the
 * form showed for it, and a picked option by its title rather than its id.
 *
 * Meta delivers a submission as the completion payload the form's design
 * defines: keys chosen by whoever built the form (`screen_0_Full_name_1` from
 * Meta's Flow Builder) and option ids (`0_Within_a_week`) instead of the words
 * the customer tapped. The design says what each one means, so it is read here:
 * WaFlow.flowJson holds it for every flow uploaded from the console, and the
 * Flows sync fetches it for flows built in Flow Builder. Without a design the
 * key is tidied into words.
 *
 * Pure: no database, so the submissions list can describe a whole page at once
 * and the tests can feed it any design.
 */

export interface FlowAnswerField {
  /** The key as submitted */
  key: string;
  /** What the form called it */
  label: string;
  /** The answer as text: option titles, "Yes"/"No", a file's name, "—" when blank */
  value: string;
  /** Photos and documents sent in the form (opened through the media route by id) */
  files?: Array<{ id: string; name: string; mime: string | null }>;
}

/** The files in an answer: a photo or document picker's list */
function filesOf(raw: unknown): FlowAnswerField['files'] {
  if (!Array.isArray(raw)) return undefined;
  const files = raw
    .filter((f): f is Record<string, unknown> => isObj(f) && typeof f.id === 'string')
    .map((f, i) => ({
      id: String(f.id),
      name: typeof f.file_name === 'string' && f.file_name ? f.file_name : `File ${i + 1}`,
      mime: typeof f.mime_type === 'string' ? f.mime_type : null,
    }));
  return files.length ? files : undefined;
}

/** How one submitted key reads. */
export interface FlowFieldInfo {
  label?: string;
  /** Option id → title, for a choice whose options are written in the design */
  options?: Map<string, string>;
}

/**
 * Display rules a caller knows better than the design: a ready-made form's own
 * field names, a fixed answer's wording, the title of a job an id refers to.
 */
export interface FlowAnswerOverride {
  label?: string;
  /** Answer value → how it reads */
  values?: Record<string, string>;
}

type Json = Record<string, unknown>;

function isObj(v: unknown): v is Json {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** A literal label; one bound to screen data (`${data.x}`) says nothing on its own. */
function literalText(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() && !v.includes('${') ? v.trim() : undefined;
}

/** `${form.x}`, `${data.x}` or `${screen.SCREEN.form.x}`: the component name it points at. */
const REFERENCE = /^\$\{(?:screen\.[A-Za-z0-9_]+\.)?(?:form|data)\.([A-Za-z0-9_]+)\}$/;

function optionsOf(source: unknown): Map<string, string> | undefined {
  if (!Array.isArray(source)) return undefined;
  const map = new Map<string, string>();
  for (const item of source) {
    if (isObj(item) && typeof item.id === 'string' && typeof item.title === 'string') {
      map.set(item.id, item.title);
    } else if (
      // A menu's item (NavigationList): its title is in its main content
      isObj(item) &&
      typeof item.id === 'string' &&
      isObj(item['main-content']) &&
      typeof item['main-content'].title === 'string'
    ) {
      map.set(item.id, item['main-content'].title);
    }
  }
  return map.size ? map : undefined;
}

/**
 * Every named input in a Flow design, and every key its completion payloads
 * send, mapped to how it reads. Walks the whole design rather than a fixed
 * shape, so inputs inside a Form, an If or a Switch are found too.
 */
export function flowFieldCatalog(flowJson: unknown): Map<string, FlowFieldInfo> {
  const components = new Map<string, FlowFieldInfo>();
  const payloads: Json[] = [];

  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (!isObj(node)) return;
    if (typeof node.type === 'string' && typeof node.name === 'string' && node.name) {
      const label = literalText(node.label) ?? literalText(node.text);
      const options = optionsOf(node['data-source']) ?? optionsOf(node['list-items']);
      if (label || options) components.set(node.name, { label, options });
    }
    const action = node['on-click-action'];
    if (isObj(action) && action.name === 'complete' && isObj(action.payload)) {
      payloads.push(action.payload);
    }
    Object.values(node).forEach(walk);
  };
  walk(isObj(flowJson) ? flowJson.screens : undefined);

  const catalog = new Map(components);
  // A completion payload may rename what it sends (`email: ${form.screen_0_Email_2}`):
  // the submitted key then means whatever input it points at
  for (const payload of payloads) {
    for (const [key, ref] of Object.entries(payload)) {
      const target = typeof ref === 'string' ? REFERENCE.exec(ref)?.[1] : undefined;
      const info = target ? components.get(target) : undefined;
      if (info) catalog.set(key, info);
    }
  }
  return catalog;
}

/**
 * A submitted key in words: Flow Builder's `screen_0_Full_name_1` reads "Full
 * name", `preferredTime` reads "Preferred time".
 */
export function humanizeFlowKey(key: string): string {
  const words = key
    .replace(/^screen_\d+_/i, '')
    .replace(/_\d+$/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase();
  const label = words || key;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function formatValue(
  value: unknown,
  options: Map<string, string> | undefined,
  values: Record<string, string> | undefined
): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') {
    if (!value.trim()) return '—';
    // Own keys only: a customer who types "constructor" must not read as Object's
    if (values && Object.prototype.hasOwnProperty.call(values, value)) return values[value];
    return options?.get(value) ?? value;
  }
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) {
    const parts = value.map((v) => formatValue(v, options, values)).filter((v) => v !== '—');
    return parts.length ? parts.join(', ') : '—';
  }
  if (isObj(value)) {
    // A photo or document picked in the form: its name says which file it is
    if (typeof value.file_name === 'string' && value.file_name) return value.file_name;
    const parts = Object.entries(value).map(
      ([k, v]) => `${humanizeFlowKey(k)}: ${formatValue(v, undefined, undefined)}`
    );
    return parts.length ? parts.join(', ') : '—';
  }
  return String(value);
}

/**
 * One submission's answers in the order they were sent. `flow_token` is our own
 * correlation id echoed back, not something the customer entered, so it is left
 * out.
 */
export function describeFlowAnswers(
  answers: unknown,
  catalog: Map<string, FlowFieldInfo> = new Map(),
  overrides: Record<string, FlowAnswerOverride> = {}
): FlowAnswerField[] {
  if (!isObj(answers)) return [];
  const fields: FlowAnswerField[] = [];
  for (const [key, raw] of Object.entries(answers)) {
    if (key === 'flow_token') continue;
    const info = catalog.get(key);
    const override = Object.prototype.hasOwnProperty.call(overrides, key)
      ? overrides[key]
      : undefined;
    const files = filesOf(raw);
    fields.push({
      key,
      label: override?.label ?? info?.label ?? humanizeFlowKey(key),
      value: formatValue(raw, info?.options, override?.values),
      ...(files ? { files } : {}),
    });
  }
  return fields;
}

/** The answers as submitted, without our correlation token. */
export function rawFlowAnswers(answers: unknown): Record<string, unknown> {
  if (!isObj(answers)) return {};
  const { flow_token: _token, ...rest } = answers;
  return rest;
}
