import type { LucideIcon } from 'lucide-react';
import {
  Accessibility,
  Activity,
  AirVent,
  Armchair,
  Award,
  Baby,
  BadgeCheck,
  BadgeIndianRupee,
  Banknote,
  BedDouble,
  BedSingle,
  BookOpen,
  BookOpenCheck,
  Brain,
  Building,
  Bus,
  BusFront,
  Cake,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarHeart,
  CalendarOff,
  CalendarRange,
  Car,
  CarTaxiFront,
  ChartLine,
  Clock,
  Code,
  Coffee,
  Coins,
  CupSoda,
  DoorOpen,
  Dumbbell,
  FileSignature,
  Flag,
  Flower2,
  Fuel,
  Gamepad2,
  Gavel,
  Gift,
  Globe,
  GraduationCap,
  HandCoins,
  HandHeart,
  HandHelping,
  HeartHandshake,
  HeartPulse,
  Home,
  Hospital,
  Hotel,
  House,
  Infinity as InfinityIcon,
  Landmark,
  Laptop,
  Leaf,
  Library,
  LifeBuoy,
  Lightbulb,
  Luggage,
  MapPin,
  Medal,
  Megaphone,
  Monitor,
  MonitorSmartphone,
  Moon,
  Music,
  Palmtree,
  PartyPopper,
  PawPrint,
  Percent,
  PersonStanding,
  PiggyBank,
  Pill,
  Plane,
  PlugZap,
  Presentation,
  Rainbow,
  Receipt,
  ReceiptIndianRupee,
  Rocket,
  Route,
  Sandwich,
  Scale,
  ScrollText,
  ShieldCheck,
  ShieldPlus,
  Shirt,
  ShowerHead,
  Smartphone,
  Smile,
  Sofa,
  Sprout,
  SquareParking,
  Stethoscope,
  Sunrise,
  Syringe,
  Tent,
  Ticket,
  Timer,
  TrendingUp,
  Trophy,
  Truck,
  Users,
  UsersRound,
  Utensils,
  UtensilsCrossed,
  Venus,
  Wallet,
  WashingMachine,
  Wifi,
  Zap,
} from 'lucide-react';
import catalog from './benefits-catalog.json';

/**
 * What an employer offers (28 Nov 2026; docs/benefits-and-job-fields/PLAN.md),
 * frontend copy. benefits-catalog.json is the backend's file
 * (backend/src/data/benefits-catalog.json) as it is: both sides' tests check
 * the two are equal, and run the same cases
 * (backend/src/services/__tests__/benefits-catalog.fixtures.json). The
 * functions below are the backend's (services/benefits-catalog.ts); the icons
 * are this side's own. No sparkle icons (icon conventions).
 */

export interface BenefitGroup {
  key: string;
  label: string;
}

export interface BenefitDef {
  key: string;
  group: string;
  label: string;
  aliases: string[];
}

/**
 * One item as stored: a catalogue item `{ key, note? }`, or the employer's
 * own `{ key: 'custom', label, group, note? }`.
 */
export interface BenefitItem {
  key: string;
  label?: string;
  group?: string;
  note?: string;
}

export const CUSTOM_BENEFIT = 'custom';

export const BENEFIT_LIMITS = {
  items: 60,
  label: 60,
  note: 80,
  preferred: 10,
} as const;

export const BENEFIT_GROUPS: readonly BenefitGroup[] = catalog.groups;
export const BENEFITS: readonly BenefitDef[] = catalog.items;

const BY_KEY = new Map(BENEFITS.map((b) => [b.key, b]));
const GROUP_BY_KEY = new Map(BENEFIT_GROUPS.map((g) => [g.key, g]));
const CATALOG_ORDER = new Map(BENEFITS.map((b, i) => [b.key, i]));
const GROUP_ORDER = new Map(BENEFIT_GROUPS.map((g, i) => [g.key, i]));
const PRIORITY = new Map(catalog.priority.map((key, i) => [key, i]));

/** Work from home, hybrid and work from anywhere: a job's Work Mode says those */
export const JOB_EXCLUDED_BENEFITS: ReadonlySet<string> = new Set(catalog.jobExcluded);

/** The job search's Benefits filter: what candidates look for first */
export const JOB_FILTER_BENEFITS: readonly string[] = catalog.jobFilter;

// ── Icons ────────────────────────────────────────────────────────────────

export const BENEFIT_GROUP_ICONS: Record<string, LucideIcon> = {
  health: HeartPulse,
  care: HandHeart,
  time_off: CalendarDays,
  pay: BadgeIndianRupee,
  savings: PiggyBank,
  loans: HandCoins,
  allowances: Receipt,
  work_style: Laptop,
  learning: GraduationCap,
  food: Utensils,
  amenities: Sofa,
  facilities: BusFront,
  stay: Home,
  legal: Scale,
  culture: PartyPopper,
};

export const BENEFIT_ICONS: Record<string, LucideIcon> = {
  // Health & insurance
  health_insurance: ShieldPlus,
  family_health_insurance: Users,
  parents_health_cover: UsersRound,
  term_life_insurance: HeartHandshake,
  accident_cover: LifeBuoy,
  critical_illness_cover: Hospital,
  opd_cover: Pill,
  dental_vision: Smile,
  health_checkup: Activity,
  onsite_doctor: Stethoscope,
  vaccination_drives: Syringe,
  mental_health_support: Brain,
  gym_allowance: Dumbbell,
  wellness_programmes: Leaf,
  // Care & family
  maternity_leave: Baby,
  paternity_leave: PersonStanding,
  adoption_leave: HandHeart,
  creche: Baby,
  childcare_support: Baby,
  elder_care_support: HandHelping,
  fertility_support: HeartPulse,
  family_days: PartyPopper,
  // Time off
  paid_leave: Palmtree,
  sick_leave: CalendarHeart,
  casual_leave: CalendarCheck,
  period_leave: Flower2,
  mental_health_days: Sunrise,
  bereavement_leave: CalendarOff,
  marriage_leave: Gift,
  birthday_leave: Cake,
  sabbatical: Plane,
  comp_off: CalendarClock,
  floating_holidays: CalendarRange,
  unlimited_leave: InfinityIcon,
  volunteering_leave: HandHelping,
  study_leave: BookOpen,
  // Pay & bonus
  performance_bonus: Trophy,
  annual_bonus: Banknote,
  joining_bonus: HandCoins,
  retention_bonus: Medal,
  referral_bonus: Megaphone,
  incentives: Percent,
  overtime_pay: Timer,
  annual_increment: TrendingUp,
  spot_awards: Award,
  profit_sharing: Coins,
  night_shift_allowance: Moon,
  // Savings, stock & retirement
  esops: ChartLine,
  rsus: ChartLine,
  nps: PiggyBank,
  vpf: PiggyBank,
  pension: Landmark,
  retirement_planning: Route,
  // Loans & money help
  salary_advance: Wallet,
  emergency_loan: LifeBuoy,
  housing_loan_help: House,
  vehicle_loan_help: Car,
  tax_planning_help: ReceiptIndianRupee,
  // Allowances & reimbursements
  travel_allowance: Fuel,
  mobile_bill: Smartphone,
  internet_allowance: Wifi,
  meal_allowance: Sandwich,
  lta: Luggage,
  home_office_allowance: Armchair,
  education_reimbursement: GraduationCap,
  uniform_provided: Shirt,
  // Work style
  wfh_days: House,
  hybrid_work: Building,
  flexible_hours: Clock,
  five_day_week: CalendarCheck,
  four_day_week: CalendarRange,
  core_hours: Timer,
  no_meeting_days: CalendarOff,
  workation: Plane,
  work_from_anywhere: Globe,
  // Learning & growth
  training_budget: BookOpenCheck,
  certification_reimbursement: BadgeCheck,
  online_courses: MonitorSmartphone,
  conferences: Presentation,
  mentorship: Lightbulb,
  leadership_programme: Rocket,
  internal_moves: Route,
  learning_days: CalendarDays,
  book_allowance: BookOpen,
  higher_studies_support: GraduationCap,
  hackathons: Code,
  // Food
  free_meals: UtensilsCrossed,
  subsidised_canteen: Utensils,
  snacks_beverages: Coffee,
  tea_coffee_pantry: CupSoda,
  // Office amenities
  recreation_room: Gamepad2,
  rest_room: BedSingle,
  office_gym: Dumbbell,
  library: Library,
  music_room: Music,
  prayer_room: DoorOpen,
  laundry: WashingMachine,
  showers: ShowerHead,
  pet_friendly_office: PawPrint,
  lactation_room: Baby,
  air_conditioned_office: AirVent,
  ergonomic_furniture: Armchair,
  laptop_provided: Laptop,
  second_monitor: Monitor,
  // Transport & facilities
  cab_pickup_drop: CarTaxiFront,
  shuttle_service: Bus,
  safe_night_drop_women: ShieldCheck,
  parking: SquareParking,
  ev_charging: PlugZap,
  power_backup: Zap,
  accessible_office: Accessibility,
  medical_room: Hospital,
  near_metro: MapPin,
  // Stay & relocation
  accommodation: BedDouble,
  hostel_pg: Hotel,
  relocation_assistance: Truck,
  joining_travel: Luggage,
  spouse_move_help: HeartHandshake,
  // Statutory & legal
  pf: Landmark,
  esi: ShieldCheck,
  gratuity: HandCoins,
  statutory_bonus: Banknote,
  appointment_letter: FileSignature,
  salary_slips: ReceiptIndianRupee,
  salary_on_time: CalendarCheck,
  posh_compliant: ShieldCheck,
  grievance_redressal: Flag,
  legal_help: Gavel,
  employee_compensation_insurance: LifeBuoy,
  lawful_hours_leave: ScrollText,
  // Culture & inclusion
  team_outings: Tent,
  festival_celebrations: PartyPopper,
  annual_awards: Trophy,
  clubs_sports: Ticket,
  volunteering_csr: Sprout,
  diversity_programmes: Rainbow,
  women_friendly: Venus,
  assistive_tools: Accessibility,
  lgbtq_inclusive: Rainbow,
  returnship: Route,
  veteran_friendly: Flag,
};

/** An item's icon: its own, or for the employer's own item its group's */
export function benefitIcon(item: BenefitItem): LucideIcon {
  if (item.key !== CUSTOM_BENEFIT && BENEFIT_ICONS[item.key]) return BENEFIT_ICONS[item.key];
  return BENEFIT_GROUP_ICONS[benefitGroupOf(item) ?? ''] ?? PartyPopper;
}

// ── The catalogue ────────────────────────────────────────────────────────

export function benefitDef(key: string): BenefitDef | undefined {
  return BY_KEY.get(key);
}

export function benefitGroup(key: string): BenefitGroup | undefined {
  return GROUP_BY_KEY.get(key);
}

export function isBenefitKey(key: unknown): key is string {
  return typeof key === 'string' && BY_KEY.has(key);
}

export function isBenefitGroup(group: unknown): group is string {
  return typeof group === 'string' && GROUP_BY_KEY.has(group);
}

/** An item a job may list (and a candidate may ask for): not a work mode */
export function isJobBenefitKey(key: unknown): key is string {
  return isBenefitKey(key) && !JOB_EXCLUDED_BENEFITS.has(key);
}

/** The group an item is in: the catalogue's, or the one the employer chose */
export function benefitGroupOf(item: BenefitItem): string | undefined {
  if (item.key === CUSTOM_BENEFIT) return item.group;
  return BY_KEY.get(item.key)?.group;
}

/**
 * A spelling as items are matched: accents, case, apostrophes and punctuation
 * set aside, "&" read as "and".
 */
export function benefitText(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9+]+/g, ' ')
    .trim();
}

const SPELLINGS = new Map<string, string>();
for (const b of BENEFITS) {
  for (const spelling of [b.label, ...b.aliases]) SPELLINGS.set(benefitText(spelling), b.key);
}

const CUSTOM_ONLY = new Map(catalog.customOnly.map((c) => [benefitText(c.label), c.group]));

/** The catalogue item a typed name is, if any ("Cab Facility" → cab_pickup_drop) */
export function matchBenefitKey(text: string): string | null {
  if (typeof text !== 'string') return null;
  return SPELLINGS.get(benefitText(text)) ?? null;
}

/** The group an employer's own item most likely belongs in (backend's rules) */
export function guessBenefitGroup(text: string): string {
  const spelled = benefitText(text);
  const known = CUSTOM_ONLY.get(spelled);
  if (known) return known;
  const words = new Set(spelled.split(' '));
  for (const [group, hints] of Object.entries(catalog.groupHints)) {
    if (hints.some((hint) => words.has(hint))) return group;
  }
  return catalog.fallbackGroup;
}

function groupForCategory(category: string): string | null {
  const spelled = benefitText(category);
  if (!spelled) return null;
  for (const g of BENEFIT_GROUPS) if (benefitText(g.label) === spelled) return g.key;
  const guessed = guessBenefitGroup(category);
  return guessed === catalog.fallbackGroup && !spelled.split(' ').includes('culture')
    ? null
    : guessed;
}

const clip = (text: string, max: number) => text.replace(/\s+/g, ' ').trim().slice(0, max);

/** A stored item's identity: its key, or for the employer's own, its name in its group */
export function benefitIdentity(item: BenefitItem): string {
  return item.key === CUSTOM_BENEFIT
    ? `custom:${item.group ?? ''}:${benefitText(item.label ?? '')}`
    : item.key;
}

/** A list as it's stored (the backend's cleanBenefitItems, same rules) */
export function cleanBenefitItems(input: unknown, opts: { forJob?: boolean } = {}): BenefitItem[] {
  if (!Array.isArray(input)) return [];
  const out: BenefitItem[] = [];
  const seen = new Set<string>();
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue;
    const { key, label, group, note } = raw as Record<string, unknown>;
    const noteText = typeof note === 'string' ? clip(note, BENEFIT_LIMITS.note) : '';
    let item: BenefitItem | null = null;
    if (key === CUSTOM_BENEFIT) {
      const name = typeof label === 'string' ? clip(label, BENEFIT_LIMITS.label) : '';
      if (!name || !isBenefitGroup(group)) continue;
      const matched = matchBenefitKey(name);
      item = matched ? { key: matched } : { key: CUSTOM_BENEFIT, label: name, group };
    } else if (isBenefitKey(key)) {
      item = { key };
    }
    if (!item) continue;
    if (opts.forJob && JOB_EXCLUDED_BENEFITS.has(item.key)) continue;
    const id = benefitIdentity(item);
    if (seen.has(id)) continue;
    seen.add(id);
    if (noteText) item.note = noteText;
    out.push(item);
    if (out.length >= BENEFIT_LIMITS.items) break;
  }
  return out;
}

/** What an employer typed before the catalogue, as items (backend's rules) */
export function foldLegacyBenefits(
  chips: unknown,
  structured: unknown,
  opts: { forJob?: boolean } = {},
): BenefitItem[] {
  const raw: BenefitItem[] = [];
  const add = (name: unknown, group: string | null) => {
    if (typeof name !== 'string' || !name.trim()) return;
    const key = matchBenefitKey(name);
    raw.push(
      key
        ? { key }
        : {
            key: CUSTOM_BENEFIT,
            label: clip(name, BENEFIT_LIMITS.label),
            group: group ?? guessBenefitGroup(name),
          },
    );
  };
  if (Array.isArray(chips)) for (const chip of chips) add(chip, null);
  if (Array.isArray(structured)) {
    for (const entry of structured) {
      if (!entry || typeof entry !== 'object') continue;
      const { category, perks } = entry as { category?: unknown; perks?: unknown };
      const group = typeof category === 'string' ? groupForCategory(category) : null;
      if (Array.isArray(perks)) for (const perk of perks) add(perk, group);
    }
  }
  return cleanBenefitItems(raw, opts);
}

/** A company's items as candidates see them: its list, else its old entries folded in */
export function companyBenefitItems(company: {
  benefitItems?: unknown;
  benefits?: unknown;
  structuredPerks?: unknown;
}): BenefitItem[] {
  if (Array.isArray(company.benefitItems)) return cleanBenefitItems(company.benefitItems);
  return foldLegacyBenefits(company.benefits, company.structuredPerks);
}

/**
 * A job's own items: its list once it has one, else its old perks folded in,
 * with the forms' two old tick boxes (accommodation, relocation assistance)
 * as their items.
 */
export function jobOwnBenefitItems(job: {
  benefitItems?: unknown;
  jobPerks?: unknown;
  accommodationProvided?: boolean | null;
  relocationAssistance?: boolean | null;
}): BenefitItem[] {
  if (Array.isArray(job.benefitItems)) return cleanBenefitItems(job.benefitItems, { forJob: true });
  const items = foldLegacyBenefits(job.jobPerks, null, { forJob: true });
  if (job.accommodationProvided) items.push({ key: 'accommodation' });
  if (job.relocationAssistance) items.push({ key: 'relocation_assistance' });
  return cleanBenefitItems(items, { forJob: true });
}

/** Never on a confidential job, or on an agency's job for a client */
export function jobShowsCompanyBenefits(job: {
  isConfidential?: boolean | null;
  clientCompanyName?: string | null;
}): boolean {
  return !job.isConfidential && !job.clientCompanyName?.trim();
}

/** The catalogue keys in a list (an employer's own items have none) */
export function benefitKeysOf(items: readonly BenefitItem[]): string[] {
  return [...new Set(items.map((i) => i.key).filter((key) => key !== CUSTOM_BENEFIT))];
}

/** An item's name: its catalogue name, or the employer's own */
export function benefitName(item: BenefitItem): string {
  if (item.key === CUSTOM_BENEFIT) return item.label ?? '';
  return BY_KEY.get(item.key)?.label ?? item.label ?? '';
}

/** Keys by what candidates look for first, then the catalogue's order */
export function byBenefitPriority(keys: readonly string[]): string[] {
  const rank = (key: string) => PRIORITY.get(key) ?? 1000 + (CATALOG_ORDER.get(key) ?? 1000);
  return [...keys].sort((a, b) => rank(a) - rank(b));
}

/** A candidate's list as stored: known job items only, no repeats, at most 10 */
export function cleanPreferredBenefits(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  for (const key of input) {
    if (isJobBenefitKey(key) && !out.includes(key)) out.push(key);
    if (out.length >= BENEFIT_LIMITS.preferred) break;
  }
  return out;
}

// ── Showing them ─────────────────────────────────────────────────────────

/** Items by what candidates look for first (catalogue items), the employer's own after */
export function itemsByPriority(items: readonly BenefitItem[]): BenefitItem[] {
  const ranked = byBenefitPriority(benefitKeysOf(items));
  const position = new Map(ranked.map((key, i) => [key, i]));
  return [...items].sort((a, b) => {
    const ra = a.key === CUSTOM_BENEFIT ? Number.MAX_SAFE_INTEGER : (position.get(a.key) ?? 0);
    const rb = b.key === CUSTOM_BENEFIT ? Number.MAX_SAFE_INTEGER : (position.get(b.key) ?? 0);
    return ra - rb;
  });
}

export interface BenefitGroupSection {
  group: BenefitGroup;
  items: BenefitItem[];
}

/**
 * Items as the pages show them: a section per group that has any, in the
 * catalogue's group order; inside, catalogue items in its order, then the
 * employer's own.
 */
export function benefitSections(items: readonly BenefitItem[]): BenefitGroupSection[] {
  const byGroup = new Map<string, BenefitItem[]>();
  for (const item of items) {
    const group = benefitGroupOf(item);
    if (!group || !GROUP_BY_KEY.has(group)) continue;
    const list = byGroup.get(group) ?? [];
    list.push(item);
    byGroup.set(group, list);
  }
  const rank = (item: BenefitItem) =>
    item.key === CUSTOM_BENEFIT
      ? Number.MAX_SAFE_INTEGER
      : (CATALOG_ORDER.get(item.key) ?? Number.MAX_SAFE_INTEGER);
  return [...byGroup.entries()]
    .sort(([a], [b]) => (GROUP_ORDER.get(a) ?? 0) - (GROUP_ORDER.get(b) ?? 0))
    .map(([key, list]) => ({
      group: GROUP_BY_KEY.get(key)!,
      items: [...list].sort((a, b) => rank(a) - rank(b)),
    }));
}

/**
 * The company's items a job shows after its own ("Also at {Company}"): none
 * on a confidential or client job, never a work mode, and none the job lists
 * already.
 */
export function alsoAtCompany(
  job: { isConfidential?: boolean | null; clientCompanyName?: string | null },
  jobItems: readonly BenefitItem[],
  companyItems: readonly BenefitItem[],
): BenefitItem[] {
  if (!jobShowsCompanyBenefits(job)) return [];
  const listed = new Set(jobItems.map(benefitIdentity));
  return companyItems.filter(
    (item) => !JOB_EXCLUDED_BENEFITS.has(item.key) && !listed.has(benefitIdentity(item)),
  );
}

/** The candidate's own benefits a job offers, in the candidate's order */
export function matchingPreferredBenefits(
  preferred: readonly string[] | null | undefined,
  jobKeys: readonly string[] | null | undefined,
): string[] {
  if (!preferred?.length || !jobKeys?.length) return [];
  const offered = new Set(jobKeys);
  return preferred.filter((key) => offered.has(key));
}

/**
 * A job card's items (D5): the search's keys (the job's own and its
 * company's where it shows them), else the job's own list with its company's
 * from the page payload.
 */
export function jobCardBenefitItems(job: {
  benefitKeys?: readonly string[] | null;
  benefitItems?: unknown;
  jobPerks?: unknown;
  accommodationProvided?: boolean | null;
  relocationAssistance?: boolean | null;
  companyBenefitItems?: readonly BenefitItem[] | null;
  isConfidential?: boolean | null;
  clientCompanyName?: string | null;
}): BenefitItem[] {
  if (Array.isArray(job.benefitKeys) && job.benefitKeys.length > 0) {
    return [...new Set(job.benefitKeys)].filter(isJobBenefitKey).map((key) => ({ key }));
  }
  const own = jobOwnBenefitItems(job);
  return [...own, ...alsoAtCompany(job, own, job.companyBenefitItems ?? [])];
}

/** The job search's Benefits filter options (D6): key to name, what candidates look for first */
export const JOB_FILTER_BENEFIT_OPTIONS: Readonly<Record<string, string>> = Object.fromEntries(
  JOB_FILTER_BENEFITS.map((key) => [key, benefitName({ key })]),
);

/** A Benefits filter's picks in words ("pf|esi" → "Provident Fund (PF), ESI") */
export function benefitPicksLabel(value: string): string {
  return value
    .split(/[|,]/)
    .map((key) => key.trim().replace(/^!/, ''))
    .filter(isBenefitKey)
    .map((key) => benefitName({ key }))
    .join(', ');
}

/**
 * The company directory's Benefits filter options (D6): the job search's short
 * list, and work from home and hybrid work, which a company offers as a whole
 */
export const COMPANY_FILTER_BENEFIT_OPTIONS: Readonly<Record<string, string>> = Object.fromEntries(
  [...JOB_FILTER_BENEFITS, 'wfh_days', 'hybrid_work'].map((key) => [key, benefitName({ key })]),
);
