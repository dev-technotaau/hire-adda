/**
 * Checks a Flow design, and the endpoint's replies to it, against the rules
 * Meta documents for Flow JSON and data exchange (flowjson + components
 * references, checked 14 Nov 2026).
 *
 * Meta validates a design on upload and reports problems as warnings, but a
 * REPLY that breaks a rule (an option title over 30 characters, an empty text, a
 * screen field missing) only fails on the customer's phone, as a generic error.
 * The designs' tests run every reply builder through `checkReply`, so those
 * mistakes fail CI instead.
 */

type Json = Record<string, unknown>;

const TEXT_LIMIT: Record<string, number> = {
  TextHeading: 80,
  TextSubheading: 80,
  TextBody: 4096,
  TextCaption: 409,
};
const LABEL_LIMIT: Record<string, number> = {
  TextInput: 20,
  TextArea: 20,
  Dropdown: 20,
  RadioButtonsGroup: 30,
  Footer: 35,
};
const OPTION_LIMIT: Record<string, { min: number; max: number }> = {
  Dropdown: { min: 1, max: 200 },
  RadioButtonsGroup: { min: 1, max: 20 },
};
const INPUTS = new Set(['TextInput', 'TextArea', 'Dropdown', 'RadioButtonsGroup']);
const OPTION_TITLE_MAX = 30;
const OPTION_DESCRIPTION_MAX = 300;
const HELPER_MAX = 80;
const MAX_COMPONENTS = 50;

const DATA_REF = /\$\{data\.([A-Za-z0-9_]+)\}/g;
const FORM_REF = /\$\{form\.([A-Za-z0-9_]+)\}/g;
const ONLY_DATA_REF = /^\$\{data\.([A-Za-z0-9_]+)\}$/;

function isObj(v: unknown): v is Json {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function screensOf(design: Json): Json[] {
  return Array.isArray(design.screens) ? (design.screens.filter(isObj) as Json[]) : [];
}

function childrenOf(screen: Json): Json[] {
  const layout = isObj(screen.layout) ? screen.layout : {};
  return Array.isArray(layout.children) ? (layout.children.filter(isObj) as Json[]) : [];
}

/** Every string anywhere inside `value`. */
function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => strings(v, out));
  else if (isObj(value)) Object.values(value).forEach((v) => strings(v, out));
  return out;
}

function checkOptions(where: string, items: unknown, type: string, problems: string[]): void {
  if (!Array.isArray(items)) {
    problems.push(`${where}: options must be an array`);
    return;
  }
  const limit = OPTION_LIMIT[type];
  if (limit && (items.length < limit.min || items.length > limit.max)) {
    problems.push(`${where}: ${items.length} options (allowed ${limit.min}–${limit.max})`);
  }
  const ids = new Set<string>();
  items.forEach((item, i) => {
    if (!isObj(item) || typeof item.id !== 'string' || typeof item.title !== 'string') {
      problems.push(`${where}[${i}]: needs a string id and title`);
      return;
    }
    if (!item.id) problems.push(`${where}[${i}]: empty id`);
    if (ids.has(item.id)) problems.push(`${where}[${i}]: duplicate id "${item.id}"`);
    ids.add(item.id);
    if (!item.title.trim()) problems.push(`${where}[${i}]: empty title`);
    if (item.title.length > OPTION_TITLE_MAX) {
      problems.push(`${where}[${i}]: title over ${OPTION_TITLE_MAX} chars`);
    }
    if (typeof item.description === 'string' && item.description.length > OPTION_DESCRIPTION_MAX) {
      problems.push(`${where}[${i}]: description over ${OPTION_DESCRIPTION_MAX} chars`);
    }
  });
}

/** Problems with a design; empty when it follows every rule checked here. */
export function checkFlowJson(design: Json): string[] {
  const problems: string[] = [];
  if (typeof design.version !== 'string') problems.push('version missing');
  const screens = screensOf(design);
  if (screens.length === 0) problems.push('no screens');
  const ids = screens.map((s) => String(s.id ?? ''));
  const idSet = new Set(ids);
  if (idSet.size !== ids.length) problems.push('duplicate screen ids');

  const usesExchange = strings(design).includes('data_exchange');
  const routing = isObj(design.routing_model) ? design.routing_model : null;
  if (usesExchange) {
    if (design.data_api_version !== '3.0') problems.push('data_api_version must be "3.0"');
    if (!routing) problems.push('routing_model required for an endpoint flow');
  }
  if (routing) {
    const inbound = new Set<string>();
    for (const [from, to] of Object.entries(routing)) {
      if (!idSet.has(from)) problems.push(`routing_model: unknown screen ${from}`);
      if (!Array.isArray(to)) {
        problems.push(`routing_model.${from}: must be an array`);
        continue;
      }
      for (const t of to) {
        if (typeof t !== 'string' || !idSet.has(t)) {
          problems.push(`routing_model.${from}: unknown ${t}`);
        }
        if (t === from) problems.push(`routing_model.${from}: routes to itself`);
        inbound.add(String(t));
      }
    }
    for (const id of ids) {
      if (!(id in routing)) problems.push(`routing_model: screen ${id} missing`);
    }
    if (!ids.some((id) => !inbound.has(id))) problems.push('routing_model: no entry screen');
    for (const s of screens) {
      const to = routing[String(s.id)];
      if (Array.isArray(to) && to.length === 0 && s.terminal !== true) {
        problems.push(`screen ${String(s.id)}: has no route on, so must be terminal`);
      }
    }
  }

  for (const screen of screens) {
    const id = String(screen.id ?? '');
    const where = `screen ${id}`;
    // Meta refuses digits here: "should only consist of alphabets and underscores"
    if (!/^[A-Z][A-Z_]*$/.test(id)) {
      problems.push(`${where}: id must be capital letters and _ (no digits)`);
    }
    if (id === 'SUCCESS') problems.push(`${where}: SUCCESS is reserved`);
    const layout = isObj(screen.layout) ? screen.layout : {};
    if (layout.type !== 'SingleColumnLayout') {
      problems.push(`${where}: layout must be SingleColumnLayout`);
    }
    const children = childrenOf(screen);
    if (children.length > MAX_COMPONENTS) {
      problems.push(`${where}: over ${MAX_COMPONENTS} components`);
    }
    const footers = children.filter((c) => c.type === 'Footer');
    if (screen.terminal === true && footers.length === 0) {
      problems.push(`${where}: terminal without a Footer`);
    }
    if (footers.length > 1) problems.push(`${where}: more than one Footer`);

    const declared = isObj(screen.data) ? screen.data : {};
    for (const [name, spec] of Object.entries(declared)) {
      if (!isObj(spec) || !('__example__' in spec)) {
        problems.push(`${where}: data.${name} needs __example__`);
      }
    }
    const inputNames = new Set(
      children.filter((c) => INPUTS.has(String(c.type))).map((c) => String(c.name ?? ''))
    );
    for (const s of strings(children)) {
      for (const m of s.matchAll(DATA_REF)) {
        if (!(m[1] in declared)) problems.push(`${where}: \${data.${m[1]}} is not declared`);
      }
      for (const m of s.matchAll(FORM_REF)) {
        if (!inputNames.has(m[1])) problems.push(`${where}: \${form.${m[1]}} names no input`);
      }
    }

    for (const c of children) {
      const type = String(c.type);
      const cw = `${where} ${type}${c.name ? ` "${String(c.name)}"` : ''}`;
      if (type in TEXT_LIMIT) {
        if (typeof c.text !== 'string' || !c.text.trim()) problems.push(`${cw}: text required`);
        else if (!ONLY_DATA_REF.test(c.text) && c.text.length > TEXT_LIMIT[type]) {
          problems.push(`${cw}: text over ${TEXT_LIMIT[type]} chars`);
        }
      }
      if (type in LABEL_LIMIT) {
        if (typeof c.label !== 'string' || !c.label.trim()) problems.push(`${cw}: label required`);
        else if (c.label.length > LABEL_LIMIT[type]) {
          problems.push(`${cw}: label over ${LABEL_LIMIT[type]}`);
        }
      }
      if (INPUTS.has(type) && (typeof c.name !== 'string' || !c.name)) {
        problems.push(`${cw}: name required`);
      }
      if (typeof c['helper-text'] === 'string' && c['helper-text'].length > HELPER_MAX) {
        problems.push(`${cw}: helper-text over ${HELPER_MAX}`);
      }
      if (type === 'Dropdown' || type === 'RadioButtonsGroup') {
        const src = c['data-source'];
        if (typeof src === 'string') {
          if (!ONLY_DATA_REF.test(src)) {
            problems.push(`${cw}: data-source must be \${data.x} or an array`);
          }
        } else {
          checkOptions(`${cw} data-source`, src, type, problems);
        }
      }
      if (type === 'Footer') {
        const action = isObj(c['on-click-action']) ? c['on-click-action'] : null;
        const name = action ? String(action.name) : '';
        if (!['data_exchange', 'complete', 'navigate'].includes(name)) {
          problems.push(`${cw}: unknown action ${name}`);
        }
        if (screen.terminal === true && name === 'navigate') {
          problems.push(`${cw}: a terminal screen cannot navigate on`);
        }
        if (name === 'navigate') {
          const next = action && isObj(action.next) ? String(action.next.name ?? '') : '';
          if (!idSet.has(next)) problems.push(`${cw}: navigates to unknown ${next}`);
        }
      }
    }
  }
  return problems;
}

function typeOk(spec: Json, value: unknown): boolean {
  switch (spec.type) {
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'array':
      return Array.isArray(value);
    case 'object':
      return isObj(value);
    default:
      return true;
  }
}

/**
 * Problems with one endpoint reply to a design: the screen exists, every field it
 * declares is there with the right type, nothing undeclared rides along, and the
 * values bound to components fit their limits.
 */
export function checkReply(design: Json, reply: { screen: string; data: Json }): string[] {
  const problems: string[] = [];
  if (reply.screen === 'SUCCESS') {
    const ext = isObj(reply.data.extension_message_response)
      ? reply.data.extension_message_response
      : null;
    const params = ext && isObj(ext.params) ? ext.params : null;
    if (!params || typeof params.flow_token !== 'string' || !params.flow_token) {
      problems.push('SUCCESS: extension_message_response.params.flow_token required');
    }
    return problems;
  }
  const screen = screensOf(design).find((s) => s.id === reply.screen);
  if (!screen) return [`reply names unknown screen ${reply.screen}`];
  const where = `reply ${reply.screen}`;
  const declared = isObj(screen.data) ? screen.data : {};

  for (const [name, spec] of Object.entries(declared)) {
    if (!(name in reply.data)) problems.push(`${where}: data.${name} missing`);
    else if (isObj(spec) && !typeOk(spec, reply.data[name])) {
      problems.push(`${where}: data.${name} wrong type`);
    }
  }
  for (const name of Object.keys(reply.data)) {
    if (name !== 'error_message' && !(name in declared)) {
      problems.push(`${where}: data.${name} not declared`);
    }
  }
  if ('error_message' in reply.data && typeof reply.data.error_message !== 'string') {
    problems.push(`${where}: error_message must be a string`);
  }

  for (const c of childrenOf(screen)) {
    const type = String(c.type);
    const bound = (prop: string): string | null => {
      const v = c[prop];
      const m = typeof v === 'string' ? ONLY_DATA_REF.exec(v) : null;
      return m ? m[1] : null;
    };
    const textField = bound('text');
    if (textField && type in TEXT_LIMIT) {
      const v = reply.data[textField];
      if (typeof v !== 'string' || !v.trim()) {
        problems.push(`${where}: ${type} text "${textField}" is empty`);
      } else if (v.length > TEXT_LIMIT[type]) {
        problems.push(`${where}: ${type} text "${textField}" too long`);
      }
    }
    const sourceField = bound('data-source');
    if (sourceField && (type === 'Dropdown' || type === 'RadioButtonsGroup')) {
      checkOptions(`${where} ${sourceField}`, reply.data[sourceField], type, problems);
    }
    const initField = bound('init-value');
    if (initField && typeof reply.data[initField] !== 'string') {
      problems.push(`${where}: init-value "${initField}" must be a string`);
    }
  }
  return problems;
}
