import { TaskRecord } from '../types';

export function formatTasksAsBullets(dayTasks: TaskRecord[]): string {
  if (!dayTasks || dayTasks.length === 0) return '';

  const lines: string[] = [];

  dayTasks.forEach((t) => {
    const baseTask = t.task.replace(/:$/, '').trim();
    const metrics: string[] = [];
    if ((t.listingsCount || 0) > 0) {
      metrics.push(`${t.listingsCount} listing${t.listingsCount === 1 ? '' : 's'}`);
    }
    if ((t.inquiriesCount || 0) > 0) {
      metrics.push(`${t.inquiriesCount} inquir${t.inquiriesCount === 1 ? 'y' : 'ies'}`);
    }

    const metricSuffix = metrics.length > 0 ? ` (${metrics.join(', ')})` : '';
    lines.push(`• ${baseTask}${metricSuffix}`);

    if (t.details && t.details.length > 0) {
      const cleanedDetails = t.details
        .map((d) => d.replace(/^\[[xX\s]\]\s*/, '').replace(/^[☐☑•\-*]\s*/, '').trim())
        .filter(Boolean);

      if (cleanedDetails.length > 0) {
        cleanedDetails.forEach((detail) => {
          lines.push(`  - ${detail}`);
        });
      }
    }
  });

  return lines.join('\n');
}

interface ParsedBulletGroup {
  main: string;
  subItems: string[];
}

function parseBulletText(rawText: string): ParsedBulletGroup[] {
  const rawLines = rawText
    .split('\n')
    .map((line) => line.replace(/\r$/, ''))
    .filter((line) => line.trim().length > 0);

  const groups: ParsedBulletGroup[] = [];

  rawLines.forEach((line) => {
    const isSubItem = /^\s{2,}[-*•☐☑]/.test(line) || /^\t+/.test(line) || /^\s*-\s+/.test(line);
    const cleaned = line
      .replace(/^\s*(?:•|-|\*|☐|☑|\[[xX\s]?\])\s*/, '')
      .replace(/:$/, '')
      .trim();

    if (!cleaned) return;

    if (isSubItem && groups.length > 0) {
      groups[groups.length - 1].subItems.push(cleaned);
    } else {
      groups.push({ main: cleaned, subItems: [] });
    }
  });

  return groups;
}

function joinNaturalList(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

function formatMetricNoteNatural(metricNote: string): string {
  const parts = metricNote
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  return joinNaturalList(parts);
}

const PROPER_NOUN_PATTERNS: Array<[RegExp, string]> = [
  [/\balpha premier group of companies\b/gi, 'Alpha Premier Group of Companies'],
  [/\balpha premier group\b/gi, 'Alpha Premier Group'],
  [/\bpresello\b/gi, 'Presello'],
  [/\b7[\s-]?eleven\b/gi, '7-Eleven'],
  [/\bvirtual office\b/gi, 'Virtual Office'],
  [/\bmental health awareness\b/gi, 'Mental Health Awareness'],

  [/\bg[\s-]?drive\b/gi, 'Google Drive'],
  [/\bgoogle drive\b/gi, 'Google Drive'],
  [/\bgoogle sheets?\b/gi, 'Google Sheets'],
  [/\bgoogle docs?\b/gi, 'Google Docs'],
  [/\bgoogle meet\b/gi, 'Google Meet'],
  [/\bmicrosoft excel\b/gi, 'Microsoft Excel'],
  [/\bmicrosoft word\b/gi, 'Microsoft Word'],
  [/\bexcel\b/gi, 'Excel'],
  [/\bcanva\b/gi, 'Canva'],
  [/\bviber\b/gi, 'Viber'],
  [/\bmessenger\b/gi, 'Messenger'],
  [/\bfb page\b/gi, 'Facebook Page'],
  [/\bfacebook page\b/gi, 'Facebook Page'],
  [/\bfb\b/gi, 'Facebook'],
  [/\bfacebook\b/gi, 'Facebook'],
  [/\binstagram\b/gi, 'Instagram'],
  [/\btiktok\b/gi, 'TikTok'],
  [/\bwhatsapp\b/gi, 'WhatsApp'],
  [/\byoutube\b/gi, 'YouTube'],
  [/\blinkedin\b/gi, 'LinkedIn'],
  [/\bjira\b/gi, 'Jira'],
  [/\bzoom\b/gi, 'Zoom'],
  [/\blamudi\b/gi, 'Lamudi'],
  [/\bcarousell\b/gi, 'Carousell'],
  [/\bcapcut\b/gi, 'CapCut'],
  [/\bphotoshop\b/gi, 'Photoshop'],
  [/\bfigma\b/gi, 'Figma'],

  [/\bdtr['’]?s\b/gi, 'DTRs'],
  [/\bdtr\b/gi, 'DTR'],
  [/\bid['’]?s\b/gi, 'IDs'],
  [/\bid\b/gi, 'ID'],
  [/\bhr\b/gi, 'HR'],
  [/\bpdf\b/gi, 'PDF'],
  [/\bled\b/gi, 'LED'],
  [/\bojt\b/gi, 'OJT'],
  [/\bceo\b/gi, 'CEO'],
  [/\bcrm\b/gi, 'CRM'],
  [/\bseo\b/gi, 'SEO'],
  [/\bkpi\b/gi, 'KPI'],
  [/\bqa\b/gi, 'QA'],
  [/\bbgc\b/gi, 'BGC'],
  [/\b(b[1-6])\b/gi, (_m: string, code: string) => code.toUpperCase()] as unknown as [RegExp, string],

  [/\bmetro manila\b/gi, 'Metro Manila'],
  [/\bquezon city\b/gi, 'Quezon City'],
  [/\bsan juan\b/gi, 'San Juan'],
  [/\blas pi[nñ]as\b/gi, 'Las Piñas'],
  [/\bpara[nñ]aque\b/gi, 'Parañaque'],
  [/\bmanila\b/gi, 'Manila'],
  [/\bmakati\b/gi, 'Makati'],
  [/\btaguig\b/gi, 'Taguig'],
  [/\bpasig\b/gi, 'Pasig'],
  [/\bpasay\b/gi, 'Pasay'],
  [/\bmarikina\b/gi, 'Marikina'],
  [/\bmandaluyong\b/gi, 'Mandaluyong'],
  [/\bvalenzuela\b/gi, 'Valenzuela'],
  [/\bcaloocan\b/gi, 'Caloocan'],
  [/\bmalabon\b/gi, 'Malabon'],
  [/\bantipolo\b/gi, 'Antipolo'],
  [/\balabang\b/gi, 'Alabang'],
  [/\bortigas\b/gi, 'Ortigas'],
  [/\bcavite\b/gi, 'Cavite'],
  [/\bbulacan\b/gi, 'Bulacan'],
  [/\brizal\b/gi, 'Rizal'],
  [/\bpampanga\b/gi, 'Pampanga'],
  [/\bbatangas\b/gi, 'Batangas'],
  [/\bcebu\b/gi, 'Cebu'],
  [/\bdavao\b/gi, 'Davao'],
  [/\bphilippines\b/gi, 'Philippines'],

  [/\bjanuary\b/gi, 'January'],
  [/\bfebruary\b/gi, 'February'],
  [/\bmarch\b/gi, 'March'],
  [/\bapril\b/gi, 'April'],
  [/\bmay\b/gi, 'May'],
  [/\bjune\b/gi, 'June'],
  [/\bjuly\b/gi, 'July'],
  [/\baugust\b/gi, 'August'],
  [/\bseptember\b/gi, 'September'],
  [/\boctober\b/gi, 'October'],
  [/\bnovember\b/gi, 'November'],
  [/\bdecember\b/gi, 'December'],
  [/\bmonday\b/gi, 'Monday'],
  [/\btuesday\b/gi, 'Tuesday'],
  [/\bwednesday\b/gi, 'Wednesday'],
  [/\bthursday\b/gi, 'Thursday'],
  [/\bfriday\b/gi, 'Friday'],
  [/\bsaturday\b/gi, 'Saturday'],
  [/\bsunday\b/gi, 'Sunday'],
  [/\bsanta\b/gi, 'Santa'],
];

const TYPO_AND_TAGLISH_REPLACEMENTS: Array<[RegExp, string]> = [
  [/[‘’]/g, "'"],
  [/[“”]/g, '"'],

  [/\boccular\b/gi, 'ocular'],
  [/\bb-?day\b/gi, 'birthday'],
  [/\bboard room\b/gi, 'boardroom'],
  [/\bphotobooth\b/gi, 'photo booth'],
  [/\baircon room\b/gi, 'air-conditioned room'],
  [/\baircon\b/gi, 'air-conditioning unit'],
  [/\bthe an\b/gi, 'an'],
  [/\brecieve(d?)\b/gi, 'receive$1'],
  [/\baccomodate(d?)\b/gi, 'accommodate$1'],
  [/\boccured\b/gi, 'occurred'],
  [/\bseperate(d?)\b/gi, 'separate$1'],
  [/\bcalender\b/gi, 'calendar'],
  [/\bshedule(d?)\b/gi, 'schedule$1'],
  [/\binquirey\b/gi, 'inquiry'],
  [/\binquires\b/gi, 'inquiries'],
  [/\blistng(s?)\b/gi, 'listing$1'],
  [/\bpostng(s?)\b/gi, 'posting$1'],
  [/\battendence\b/gi, 'attendance'],
  [/\bdocumet(s?)\b/gi, 'document$1'],
  [/\bmanagment\b/gi, 'management'],
  [/\bpresentaion(s?)\b/gi, 'presentation$1'],
  [/\borientaion\b/gi, 'orientation'],
  [/\bspreadhseet(s?)\b/gi, 'spreadsheet$1'],
  [/\bwhich headed by\b/gi, 'led by'],
  [/\bheaded by\b/gi, 'led by'],
  [/\bsystems pdf\b/gi, "system's PDF"],
  [/\bstarting to (\d+(?:st|nd|rd|th)) to this day\b/gi, 'from the $1 to the present'],

  [/\bgc['’]?s\b/gi, 'group chats'],
  [/\bgcs\b/gi, 'group chats'],
  [/\bgc\b/gi, 'group chat'],
  [/\bxerox(ed|ing)?\b/gi, 'photocopied'],
  [/\bco-interns\b/gi, 'fellow interns'],
  [/\bco-intern\b/gi, 'fellow intern'],
  [/\bcoworkers?\b/gi, 'colleagues'],
  [/\bco-workers?\b/gi, 'colleagues'],
  [/\binfo\b/gi, 'information'],
  [/\bpics\b/gi, 'photos'],
  [/\bpic\b/gi, 'photo'],
  [/\bthru\b/gi, 'through'],
  [/\bw\/\s*/gi, 'with '],
  [/\btime out\b/gi, 'time-out'],
  [/\bearly outs\b/gi, 'early-outs'],
  [/\bearly out\b/gi, 'early-out'],
  [/\bhalf days\b/gi, 'half-days'],
  [/\bthrow (?:the )?(?:garbage|trash)\b/gi, 'disposed of office waste'],
  [/\b(?:garbage|trash)\b/gi, 'office waste'],

  [/\bnag-?post(?:ing)?\b/gi, 'posted'],
  [/\bnag-?linis\b/gi, 'cleaned'],
  [/\bnag-?ayos\b/gi, 'organized'],
  [/\bnag-?assist\b/gi, 'assisted'],
  [/\b(?:tumulong|nagtulong|nag-tulong)\b/gi, 'assisted'],
  [/\bnag-?encode\b/gi, 'encoded'],
  [/\bnag-?print\b/gi, 'printed'],
  [/\bnag-?scan\b/gi, 'scanned'],
  [/\bnag-?xerox\b/gi, 'photocopied'],
  [/\bnag-?reply\b/gi, 'replied'],
  [/\bnag-?(?:chat|message)\b/gi, 'messaged'],
  [/\bnag-?(?:tawag|call)\b/gi, 'called'],
  [/\bnag-?hanap\b/gi, 'searched for'],
  [/\bnag-?check\b/gi, 'checked'],
  [/\bnag-?update\b/gi, 'updated'],
  [/\bnag-?upload\b/gi, 'uploaded'],
  [/\bnag-?edit\b/gi, 'edited'],
  [/\bnag-?create\b/gi, 'created'],
  [/\b(?:gumawa|naggawa|nag-gawa)\b/gi, 'created'],
  [/\bnag-?attend\b/gi, 'attended'],
  [/\bnag-?meeting\b/gi, 'attended a team meeting'],
  [/\bnag-?ocular\b/gi, 'assisted with a property ocular inspection'],
  [/\b(?:nag-?bili|bumili)\b/gi, 'purchased'],
  [/\b(?:nag-?kuha|kumuha)\b/gi, 'collected'],
  [/\bnag-?tapon\b/gi, 'disposed of'],
  [/\bbasura\b/gi, 'office waste'],
  [/\bsome\s+(files|documents|papers)\b/gi, 'office $1'],
  [/\bfor\s+print\b/gi, 'for printing'],
  [/\bpara sa\b/gi, 'for'],
  [/\bkasama sina\b/gi, 'with'],
  [/\bkasama si\b/gi, 'with'],
  [/\bng mga\b/gi, 'of the'],
  [/\bsa mga\b/gi, 'for the'],
  [/\bng\b/gi, 'the'],
  [/\bsa\b/gi, 'in'],
  [/\byung\b/gi, 'the'],
  [/\btapos\b/gi, 'and'],
  [/\bat\s+(cleaned|organized|assisted|printed|encoded|posted|updated|checked|created|replied|messaged|called|prepared|sorted|filed|uploaded|edited|photocopied|scanned)\b/gi, 'and $1'],
  [/\bmga\b/gi, ''],
  [/\bpo\b/gi, ''],
];

function normalizeInlinePhrase(raw: string): string {
  let text = raw.replace(/\s+/g, ' ').trim().toLowerCase();

  for (const [pattern, replacement] of TYPO_AND_TAGLISH_REPLACEMENTS) {
    text = text.replace(pattern, replacement);
  }

  text = text.replace(
    /\b(sr\.?|sir)\s+([a-z][a-z'’-]*)/gi,
    (_m, _hon, name: string) => `Sir ${name.charAt(0).toUpperCase()}${name.slice(1)}`
  );
  text = text.replace(
    /\b(ma['’]?am|mam)\s+([a-z][a-z'’-]*)/gi,
    (_m, _hon, name: string) => `Ma'am ${name.charAt(0).toUpperCase()}${name.slice(1)}`
  );
  text = text.replace(/\b(?:ma['’]?am|mam)\b/gi, "Ma'am");

  text = text.replace(
    /\b(mr|ms|mrs|dr|engr|atty)\.?\s+([a-z][a-z'’-]*)/gi,
    (_m, title: string, name: string) =>
      `${title.charAt(0).toUpperCase()}${title.slice(1).toLowerCase()}. ${name.charAt(0).toUpperCase()}${name.slice(1)}`
  );

  text = text.replace(
    /\b([a-z]+)\s+alpha\b/gi,
    (_m, first: string) => `${first.charAt(0).toUpperCase()}${first.slice(1).toLowerCase()} Alpha`
  );

  text = text.replace(/\bgroup\s+(\d+)\b/gi, 'Group $1');

  for (const [pattern, replacement] of PROPER_NOUN_PATTERNS) {
    if (typeof replacement === 'function') {
      text = text.replace(pattern, replacement as unknown as (sub: string, ...args: string[]) => string);
    } else {
      text = text.replace(pattern, replacement);
    }
  }

  text = text.replace(/\bi\b/g, 'I');
  text = text.replace(/\bi'([a-z]+)\b/gi, (_m, suffix: string) => `I'${suffix.toLowerCase()}`);

  text = text.replace(/\s+/g, ' ').trim();
  return text;
}

const VERB_TO_PAST: Record<string, string> = {
  look: 'searched',
  looking: 'searched',
  search: 'searched',
  searching: 'searched',
  find: 'sourced',
  finding: 'sourced',
  check: 'reviewed',
  checking: 'reviewed',
  'cross-check': 'cross-checked',
  'double-check': 'double-checked',
  update: 'updated',
  updating: 'updated',
  updated: 'updated',
  create: 'created',
  creating: 'created',
  created: 'created',
  prepare: 'prepared',
  preparing: 'prepared',
  prepared: 'prepared',
  send: 'sent',
  sending: 'sent',
  sent: 'sent',
  organize: 'organized',
  organizing: 'organized',
  organized: 'organized',
  follow: 'followed',
  following: 'followed',
  coordinate: 'coordinated',
  coordinating: 'coordinated',
  review: 'reviewed',
  reviewing: 'reviewed',
  reviewed: 'reviewed',
  encode: 'encoded',
  encoding: 'encoded',
  encoded: 'encoded',
  compile: 'compiled',
  compiling: 'compiled',
  make: 'prepared',
  making: 'prepared',
  made: 'created',
  attend: 'attended',
  attending: 'attended',
  attended: 'attended',
  reply: 'replied',
  replying: 'replied',
  replied: 'replied',
  manage: 'managed',
  managing: 'managed',
  managed: 'managed',
  help: 'assisted',
  helping: 'assisted',
  helped: 'assisted',
  assist: 'assisted',
  assisting: 'assisted',
  assisted: 'assisted',
  do: 'completed',
  doing: 'completed',
  print: 'printed',
  printing: 'printed',
  printed: 'printed',
  photocopy: 'photocopied',
  photocopying: 'photocopied',
  photocopied: 'photocopied',
  scan: 'scanned',
  scanning: 'scanned',
  scanned: 'scanned',
  clean: 'cleaned',
  cleaning: 'cleaned',
  cleaned: 'cleaned',
  cleanup: 'cleaned and organized',
  clear: 'cleared',
  clearing: 'cleared',
  cleared: 'cleared',
  fix: 'repaired and adjusted',
  fixing: 'repaired and adjusted',
  fixed: 'repaired and adjusted',
  assemble: 'assembled',
  assembling: 'assembled',
  assembled: 'assembled',
  arrange: 'arranged',
  arranging: 'arranged',
  arranged: 'arranged',
  decorate: 'decorated',
  decorating: 'decorated',
  decorated: 'decorated',
  sign: 'signed',
  signing: 'signed',
  signed: 'signed',
  distribute: 'distributed',
  distributing: 'distributed',
  distributed: 'distributed',
  compute: 'computed',
  computing: 'computed',
  computed: 'computed',
  email: 'emailed',
  emailing: 'emailed',
  emailed: 'emailed',
  call: 'called',
  calling: 'called',
  called: 'called',
  message: 'messaged',
  messaging: 'messaged',
  messaged: 'messaged',
  answer: 'addressed',
  answering: 'addressed',
  answered: 'addressed',
  receive: 'received',
  receiving: 'received',
  received: 'received',
  get: 'collected',
  getting: 'collected',
  buy: 'purchased',
  buying: 'purchased',
  bought: 'purchased',
  put: 'filed',
  putting: 'filed',
  sort: 'sorted',
  sorting: 'sorted',
  separate: 'sorted',
  separating: 'sorted',
  cut: 'cut and prepared',
  cutting: 'cut and prepared',
  finalize: 'finalized',
  finalizing: 'finalized',
  finalized: 'finalized',
  improve: 'improved',
  improving: 'improved',
  improved: 'improved',
  operate: 'operated',
  operating: 'operated',
  participate: 'participated',
  participating: 'participated',
  participated: 'participated',
  learn: 'learned',
  learning: 'learned',
  learned: 'learned',
  teach: 'guided',
  teaching: 'guided',
  taught: 'guided',
  troubleshoot: 'troubleshot',
  troubleshot: 'troubleshot',
  give: 'provided',
  giving: 'provided',
  write: 'wrote',
  writing: 'wrote',
  move: 'relocated',
  moving: 'relocated',
  transfer: 'transferred',
  transferring: 'transferred',
  handle: 'handled',
  handling: 'handled',
  process: 'processed',
  processing: 'processed',
  submit: 'submitted',
  submitting: 'submitted',
  verify: 'verified',
  verifying: 'verified',
  record: 'recorded',
  recording: 'recorded',
  monitor: 'monitored',
  monitoring: 'monitored',
  track: 'tracked',
  tracking: 'tracked',
  draft: 'drafted',
  drafting: 'drafted',
  design: 'designed',
  designing: 'designed',
  edit: 'edited',
  editing: 'edited',
  edited: 'edited',
  upload: 'uploaded',
  uploading: 'uploaded',
  uploaded: 'uploaded',
  post: 'published',
  posting: 'published',
  posted: 'published',
  go: 'proceeded',
  went: 'proceeded',
  take: 'took',
  took: 'took',
  individually: 'individually',
  temporarily: 'temporarily',
  successfully: 'successfully',
};

function toFormalPastClause(group: ParsedBulletGroup): string {
  const raw = group.main.replace(/\.$/, '').trim();

  const metricMatch = raw.match(/\(([^)]*(?:listing|inquir)[^)]*)\)\s*$/i);
  const metricNote = metricMatch ? formatMetricNoteNatural(metricMatch[1].trim()) : '';
  const coreRaw = metricMatch ? raw.slice(0, metricMatch.index).trim() : raw;
  const normalized = normalizeInlinePhrase(coreRaw);
  const lower = normalized.toLowerCase();

  if (lower.includes('listing') && lower.includes('inquir')) {
    const base = 'searched for property listings and monitored client inquiries';
    return metricNote ? `${base}, successfully recording ${metricNote}` : base;
  }

  if (
    lower.includes('listing') &&
    (lower.includes('look') || lower.includes('search') || lower.includes('find'))
  ) {
    const base = 'searched for and sourced potential property listings';
    return metricNote ? `${base}, successfully recording ${metricNote}` : base;
  }

  if (
    lower.includes('inquir') &&
    (lower.includes('look') || lower.includes('search') || lower.includes('monitor') || lower.includes('check'))
  ) {
    const base = 'monitored and tracked incoming client inquiries';
    return metricNote ? `${base}, successfully recording ${metricNote}` : base;
  }

  if (lower.includes('lf intern') || lower.includes('intern hiring')) {
    return 'created and published internship recruitment postings across online platforms';
  }

  if (lower.includes('facebook page album')) {
    if (lower.includes('delet') || lower.includes('sold')) {
      return 'updated the company Facebook Page album by removing sold property listings';
    }
    return 'created, published, and shared property postings on the company Facebook Page album';
  }

  if (
    lower === 'posting' ||
    lower === 'postings' ||
    lower.startsWith('posting') ||
    lower.startsWith('postings') ||
    lower.includes('post ')
  ) {
    const base = 'created and published social media property postings across various online platforms';
    return metricNote ? `${base}, successfully recording ${metricNote}` : base;
  }

  if (lower.includes('google drive') || lower.includes('upload')) {
    const base =
      'organized and uploaded property listing files and visual assets to the company Google Drive repository';
    return metricNote ? `${base}, recording ${metricNote}` : base;
  }

  if (/^up\s+viber\s+concerns?$/i.test(normalized)) {
    return 'followed up on pending client concerns via Viber';
  }
  if (/^up\s+messenger\s+concerns?$/i.test(normalized)) {
    return 'followed up on pending client concerns via Messenger';
  }
  if (/^up\s+(?:the\s+)?daily\s+progress/i.test(normalized)) {
    return 'updated and monitored the daily progress report';
  }

  if (
    lower.includes('reply') ||
    lower.includes('group chat') ||
    lower.includes('viber') ||
    (lower.includes('client') && (lower.includes('inquir') || lower.includes('concern') || lower.includes('communicat')))
  ) {
    const platformMatch = normalized.match(/\b(Viber|Messenger|WhatsApp|Facebook|Instagram|Email)\b/i);
    const platform = platformMatch ? ` via ${platformMatch[1]}` : '';
    const hasGc = /group chat/i.test(normalized);
    const base = hasGc
      ? `responded to client inquiries and created dedicated client group chats${platform}`
      : `handled client communications and responded promptly to inquiries${platform}`;
    return metricNote ? `${base}, successfully recording ${metricNote}` : base;
  }

  if (lower === 'ocular' || lower === 'ocular inspection') {
    return 'assisted with scheduled property ocular inspections';
  }
  if (lower.includes('ocular')) {
    return 'updated documentation and assisted with property ocular inspection activities';
  }

  if (lower.includes('meeting') || lower.includes('briefing') || lower.includes('huddle')) {
    const cleanedTopic = normalized
      .replace(/^(?:attended|attending|joined|joining)\s+(?:a\s+|the\s+)?/i, '')
      .replace(/\b(?:for\s+)?tomorrow\b/gi, '')
      .replace(/\babout\b/gi, 'regarding')
      .replace(/\s+/g, ' ')
      .trim();
    if (/^meeting\b/i.test(cleanedTopic) || /^brief\b/i.test(cleanedTopic) || /^company meeting\b/i.test(cleanedTopic)) {
      return `participated in a ${cleanedTopic}`;
    }
    return `participated in a team meeting regarding ${cleanedTopic}`;
  }

  if (lower === "cleaner's duty" || lower === 'cleaners duty') {
    return 'performed assigned office cleanliness and workspace organization duties';
  }

  if (lower === 'virtual office') {
    return 'handled virtual office administrative and listing support tasks';
  }

  if (/^make\s+an?\s+excuse\s+letter$/i.test(normalized)) {
    return 'prepared an official excuse letter';
  }

  if (/^cross[\s-]check\b/i.test(normalized)) {
    const rest = normalized.replace(/^cross[\s-]check(?:ed|ing)?\s*/i, '');
    return `cross-checked ${rest}`;
  }
  if (/^double[\s-]check\b/i.test(normalized)) {
    const rest = normalized.replace(/^double[\s-]check(?:ed|ing)?\s*/i, '');
    return `double-checked ${rest}`;
  }

  if (/^(?:Sir|Ma'am)\s+[A-Z][a-z'’-]*\s+taught\s+me\s+/i.test(normalized)) {
    const match = normalized.match(/^((?:Sir|Ma'am)\s+[A-Z][a-z'’-]*)\s+taught\s+me\s+(.+)$/i);
    if (match) {
      return `learned from ${match[1]} ${match[2]}`;
    }
  }
  if (/^(?:Sir|Ma'am)\s+[A-Z][a-z'’-]*\s+ask(?:ed)?\s+me\s+to\s+/i.test(normalized)) {
    const match = normalized.match(/^((?:Sir|Ma'am)\s+[A-Z][a-z'’-]*)\s+ask(?:ed)?\s+me\s+to\s+([a-z]+)\b(.*)$/i);
    if (match) {
      const verb = match[2].toLowerCase();
      const gerundOverrides: Record<string, string> = {
        separate: 'sorting',
        sort: 'sorting',
        print: 'printing',
        organize: 'organizing',
        prepare: 'preparing',
        encode: 'encoding',
        check: 'checking',
        clean: 'cleaning',
      };
      const gerund = gerundOverrides[verb] || (verb.endsWith('e') ? `${verb.slice(0, -1)}ing` : `${verb}ing`);
      return `assisted ${match[1]} in ${gerund}${match[3]}`;
    }
  }

  const helpVerbMatch = normalized.match(
    /^(?:help|helped|helping|assist|assisted|assisting)\s+((?:Sir|Ma'am)\s+[A-Z][a-z'’-]*|my\s+fellow\s+interns?|fellow\s+interns?)\s+(print|find|throw|organize|sort|clean|prepare|edit|fix|move|encode|scan)\b(.*)$/i
  );
  if (helpVerbMatch) {
    const person = helpVerbMatch[1];
    const baseVerb = helpVerbMatch[2].toLowerCase();
    const rest = helpVerbMatch[3];
    const gerundMap: Record<string, string> = {
      print: 'printing',
      find: 'locating',
      throw: 'disposing of',
      organize: 'organizing',
      sort: 'sorting',
      clean: 'cleaning',
      prepare: 'preparing',
      edit: 'editing',
      fix: 'fixing',
      move: 'relocating',
      encode: 'encoding',
      scan: 'scanning',
    };
    return `assisted ${person} in ${gerundMap[baseVerb] || `${baseVerb}ing`}${rest}`;
  }

  const firstWordMatch = normalized.match(/^([A-Za-z'-]+)\b(.*)$/);
  let phrase = normalized;

  if (firstWordMatch) {
    const firstWord = firstWordMatch[1];
    const remainder = firstWordMatch[2];
    const firstLower = firstWord.toLowerCase();

    if (VERB_TO_PAST[firstLower]) {
      phrase = `${VERB_TO_PAST[firstLower]}${remainder}`;
    } else if (firstLower.endsWith('ed')) {
      phrase = `${firstLower}${remainder}`;
    } else if (firstLower.endsWith('ing')) {
      phrase = `worked on ${firstLower}${remainder}`;
    } else {
      phrase = `completed ${phrase}`;
    }
  }

  phrase = phrase.replace(
    /\band\s+(print|scan|send|check|update|create|edit|clean|fix|upload|organize|prepare|write|give|share|post)\b/gi,
    (_m, v: string) => `and ${VERB_TO_PAST[v.toLowerCase()] || v}`
  );

  phrase = phrase.replace(/\bsome\s+(files|documents|papers)\b/gi, 'office $1');

  return metricNote ? `${phrase}, successfully recording ${metricNote}` : phrase;
}

function polishFinalParagraph(paragraph: string): string {
  let result = paragraph
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/\.{2,}/g, '.')
    .replace(/,\s*,/g, ',')
    .replace(/\b(the|a|an|and|to|in|for|of)\s+\1\b/gi, '$1')
    .trim();

  result = result.replace(/(^|[.!?]\s+)([a-z])/g, (_m, prefix: string, ch: string) => {
    return `${prefix}${ch.toUpperCase()}`;
  });

  if (result && !/[.!?]$/.test(result)) {
    result += '.';
  }

  return result;
}

const DAILY_LEAD_SUBJECTS = [
  'I',
  'Throughout the workday, I',
  'During my shift, I',
  'For this workday, I',
  'As part of my daily internship duties, I',
];

const SECOND_SENTENCE_TRANSITIONS = [
  'In addition, I',
  'Furthermore, I',
  'Moreover, I',
  'Additionally, I',
];

export function convertBulletsToParagraph(rawText: string, seedIndex = 0): string {
  const trimmed = rawText.trim();
  if (!trimmed) return '';

  const hasBulletMarkers = /(?:^|\n)\s*(?:•|-|\*|☐|☑|\[[xX\s]?\])\s*/.test(trimmed);
  const lineCount = trimmed.split('\n').filter((l) => l.trim().length > 0).length;
  if (!hasBulletMarkers && lineCount === 1 && trimmed.length > 90 && trimmed.endsWith('.')) {
    return polishFinalParagraph(normalizeInlinePhrase(trimmed));
  }

  const groups = parseBulletText(trimmed);
  if (groups.length === 0) return trimmed;

  const clauses: string[] = [];
  const seen = new Set<string>();
  groups.forEach((g) => {
    const clause = toFormalPastClause(g);
    const key = clause.toLowerCase();
    if (clause && !seen.has(key)) {
      seen.add(key);
      clauses.push(clause);
    }
  });

  if (clauses.length === 0) return trimmed;

  const lead = DAILY_LEAD_SUBJECTS[seedIndex % DAILY_LEAD_SUBJECTS.length];

  if (clauses.length === 1) {
    return polishFinalParagraph(`${lead} ${clauses[0]}.`);
  }

  if (clauses.length === 2) {
    const connector = clauses[0].includes(',') ? ', and' : ' and';
    return polishFinalParagraph(`${lead} ${clauses[0]}${connector} ${clauses[1]}.`);
  }

  const firstConnector = clauses[0].includes(',') ? ', and' : ' and';
  const firstTwo = `${lead} ${clauses[0]}${firstConnector} ${clauses[1]}.`;
  const remaining = clauses.slice(2);
  const transition = SECOND_SENTENCE_TRANSITIONS[seedIndex % SECOND_SENTENCE_TRANSITIONS.length];
  const secondSentence = `${transition} ${joinNaturalList(remaining)}.`;

  return polishFinalParagraph(`${firstTwo} ${secondSentence}`);
}

export function generateWholeWeekSummary(
  weekTasks: TaskRecord[],
  periodLabel: string
): string {
  if (!weekTasks || weekTasks.length === 0) return '';

  let totalListings = 0;
  let totalInquiries = 0;
  let hasListingSearch = false;
  let hasPosting = false;
  let hasFbAlbum = false;
  let hasDriveUpload = false;
  let hasClientComm = false;
  let hasClientGc = false;
  let commPlatform = '';
  let hasAssisting = false;
  let hasDtrAdmin = false;
  const meetingTopics: string[] = [];
  const otherClauses: string[] = [];
  const seenMeetings = new Set<string>();
  const seenOthers = new Set<string>();

  weekTasks.forEach((t) => {
    totalListings += t.listingsCount || 0;
    totalInquiries += t.inquiriesCount || 0;

    const clean = t.task.replace(/:$/, '').replace(/\.$/, '').trim();
    if (!clean) return;
    const normalized = normalizeInlinePhrase(clean);
    const lower = normalized.toLowerCase();

    if (
      (lower.includes('listing') && lower.includes('inquir')) ||
      (lower.includes('listing') && (lower.includes('look') || lower.includes('search') || lower.includes('find')))
    ) {
      hasListingSearch = true;
      return;
    }

    if (lower.includes('facebook page album')) {
      hasFbAlbum = true;
      return;
    }

    if (
      lower === 'posting' ||
      lower === 'postings' ||
      lower.startsWith('posting') ||
      lower.startsWith('postings') ||
      lower.includes('post ')
    ) {
      hasPosting = true;
      return;
    }

    if (lower.includes('google drive') || lower.includes('upload')) {
      hasDriveUpload = true;
      return;
    }

    if (
      lower.includes('reply') ||
      lower.includes('group chat') ||
      lower.includes('viber') ||
      (lower.includes('client') && (lower.includes('inquir') || lower.includes('concern')))
    ) {
      hasClientComm = true;
      if (lower.includes('group chat')) hasClientGc = true;
      const platMatch = normalized.match(/\b(Viber|Messenger|WhatsApp|Facebook|Instagram|Email)\b/i);
      if (platMatch && !commPlatform) {
        commPlatform = platMatch[1];
      }
      return;
    }

    if (lower.includes('dtr') || lower.includes('attendance')) {
      hasDtrAdmin = true;
      return;
    }

    if (lower.includes('meeting') || lower.includes('briefing') || lower.includes('huddle')) {
      const topic = normalized
        .replace(/^(?:attended|attending|joined|joining)\s+(?:a\s+|the\s+)?/i, '')
        .replace(/\b(?:for\s+)?tomorrow\b/gi, '')
        .replace(/\babout\b/gi, 'regarding')
        .replace(/\s+/g, ' ')
        .trim();
      const key = topic.toLowerCase();
      if (topic && !seenMeetings.has(key)) {
        seenMeetings.add(key);
        meetingTopics.push(topic);
      }
      return;
    }

    if (lower.includes('assist')) {
      hasAssisting = true;
      return;
    }

    const polished = toFormalPastClause({ main: clean, subItems: [] });
    const key = polished.toLowerCase();
    if (polished && !seenOthers.has(key)) {
      seenOthers.add(key);
      otherClauses.push(polished);
    }
  });

  const metricParts: string[] = [];
  if (totalListings > 0) {
    metricParts.push(`${totalListings} property listing${totalListings === 1 ? '' : 's'}`);
  }
  if (totalInquiries > 0) {
    metricParts.push(`${totalInquiries} client inquir${totalInquiries === 1 ? 'y' : 'ies'}`);
  }
  const metricPhrase =
    metricParts.length > 0 ? `, successfully recording a total of ${joinNaturalList(metricParts)}` : '';

  const coreClauses: string[] = [];
  if (hasListingSearch || metricParts.length > 0) {
    coreClauses.push(
      `searched for property listings and monitored client inquiries${metricPhrase}`
    );
  }
  if (hasPosting || hasFbAlbum) {
    coreClauses.push(
      'created and published social media property postings across various online platforms'
    );
  }
  if (hasDriveUpload) {
    coreClauses.push(
      'organized and uploaded property listing files and visual assets to the company Google Drive repository'
    );
  }

  const secondaryClauses: string[] = [];
  if (hasClientComm) {
    const platSuffix = commPlatform ? ` via ${commPlatform}` : '';
    secondaryClauses.push(
      hasClientGc
        ? `responded to client inquiries and created dedicated client group chats${platSuffix}`
        : `handled client communications and responded promptly to inquiries${platSuffix}`
    );
  }

  if (hasDtrAdmin) {
    secondaryClauses.push('reviewed and monitored intern attendance and Daily Time Records (DTRs)');
  }

  if (meetingTopics.length === 1) {
    const topic = meetingTopics[0];
    secondaryClauses.push(
      `participated in a ${/^meeting\b|^company meeting\b|^brief\b/i.test(topic) ? topic : `team meeting regarding ${topic}`}`
    );
  } else if (meetingTopics.length > 1) {
    const formattedTopics = meetingTopics.slice(0, 3).map((t) =>
      /^meeting\b|^company meeting\b/i.test(t) ? t : `the ${t}`
    );
    secondaryClauses.push(
      `participated in scheduled team meetings, including ${joinNaturalList(formattedTopics)}`
    );
  }

  if (hasAssisting) {
    secondaryClauses.push('assisted colleagues and fellow interns with daily office operations');
  }

  if (otherClauses.length > 0) {
    secondaryClauses.push(...otherClauses.slice(0, 3));
  }

  const periodPrefix = periodLabel
    ? `During the week of ${periodLabel}`
    : 'Throughout the selected internship week';

  const sentences: string[] = [];

  if (coreClauses.length > 0) {
    const joinedCore =
      coreClauses.length === 2 && coreClauses[0].includes(',')
        ? `${coreClauses[0]}, and ${coreClauses[1]}`
        : joinNaturalList(coreClauses);
    sentences.push(`${periodPrefix}, I ${joinedCore}.`);
    if (secondaryClauses.length > 0) {
      sentences.push(`In addition, I ${joinNaturalList(secondaryClauses)}.`);
    }
  } else if (secondaryClauses.length > 0) {
    sentences.push(`${periodPrefix}, I ${joinNaturalList(secondaryClauses)}.`);
  } else {
    sentences.push(
      `${periodPrefix}, I carried out assigned daily office and administrative internship duties.`
    );
  }

  sentences.push(
    'Overall, these weekly accomplishments contributed to ongoing real estate marketing operations, client coordination, and administrative support.'
  );

  return polishFinalParagraph(sentences.join(' '));
}
