import { InternProfile, TaskRecord, TurnoverRow } from '../types';
import { findInternProfile } from '../data/internDirectory';

export interface CompiledTurnoverResult {
  employeeNo: string;
  displayName: string;
  fullName: string;
  role: string;
  rows: TurnoverRow[];
  totalLogsScanned: number;
  qualifyingLogsCount: number;
  dateRangeLabel: string;
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function joinNaturalList(items: string[]): string {
  const unique = Array.from(new Set(items.map((i) => i.trim()).filter(Boolean)));
  if (unique.length === 0) return '';
  if (unique.length === 1) return unique[0];
  if (unique.length === 2) return `${unique[0]} and ${unique[1]}`;
  return `${unique.slice(0, -1).join(', ')}, and ${unique[unique.length - 1]}`;
}

export function isRoutineOrNonTurnoverTask(task: TaskRecord): boolean {
  const raw = (task.task || '').trim();
  if (!raw || raw.length < 4) return true;

  const lower = raw.toLowerCase();

  const routinePatterns: RegExp[] = [
    /\blook(?:ing)?\s+for\b.*(?:listing|inquir)/i,
    /\blistings?\s+and\s+inquir/i,
    /^postings?(?:\s+today|\s*\(.*?\))?\s*[:.]?$/i,
    /^warehouse\s+posting\s*[:.]?$/i,
    /^posting\s+(?:a\s+)?(?:property|warehouse|commercial|office|lot|condo|in\s+groups)/i,
    /^posted\s+(?:warehouse|commercial|office|lot|condo|property|listings?)/i,
    /\b(?:posting|post)\s+in\s+(?:fb\s+)?groups?\b/i,
    /^(?:added|add)\s+to\s+(?:g?drive|album|list)\b/i,
    /^fb\s+page\s+album\b/i,
    /^schedul(?:e|ing)(?:\s*\/\s*posting)?\s*[:.]?$/i,
    /^schedule\s+postings?\b/i,
    /^publish\s+posts?\b/i,
    /^deleting\s+sold\s+propert/i,
    /^compiled?\s+listings?\b/i,
    /^compile\s+all\s+(?:the\s+)?new\s+listings?\b/i,
    /^listing\s*[:.]?$/i,
    /^listing\s+inventory\b/i,
    /^organize\s+apr\s+listing/i,
    /^check\s+(?:commercial\s+)?posting\b/i,
    /^assist\s+all\s+interns\s+on\s+switching\s+groups/i,
    /^(?:2026\s+)?(?:new\s+)?virtual\s+office\b/i,
    /^hiring\s+interns?\b/i,
    /^look\s+for\s+interns?\b/i,
    /^tallying\b/i,
  ];

  if (routinePatterns.some((re) => re.test(raw))) return true;

  if (
    (task.listingsCount > 0 || task.inquiriesCount > 0) &&
    (lower.includes('listing') || lower.includes('inquir'))
  ) {
    return true;
  }

  const propertyListingPatterns: RegExp[] = [
    /\b(?:warehouse|commercial|office\s+space|house\s+and\s+lot|apartments?|residential|condo(?:minium)?|building)\s+for\s+(?:lease|rent|sale)\b/i,
    /\bfor\s+(?:lease|rent|sale)\s+(?:in\s+)?(?:qc|quezon|makati|taguig|bgc|pasig|pasay|manila|valenzuela|caloocan|bulacan|cavite|laguna|rizal|pampanga|batangas|novaliches|sta\.?\s*mesa|mandaluyong|paranaque|parañaque|las\s+piñas|las\s+pinas)/i,
    /\b\d[\d,\.]*\s*sqm\b/i,
    /^[a-zñ\s.\-/]+,\s*\d[\d,.\-+\s]*[a-z]/i,
    /^(?:g\/f|2\/f|3\/f|sitio|brgy\.?)\s+/i,
    /\b(?:brgy\.|subd\.|village,)\s+.*\b(?:city|rizal|cavite|bulacan|pampanga|laguna|valenzuela|quezon|manila|antipolo|angeles)\b/i,
    /^client\s+[a-z\s]+\/\s*09\d+/i,
    /^\d+(?:\.\d+)?\s*(?:storey|stories|story)\s+building\b/i,
    /\bbrand\s+new\s+warehouse\b/i,
    /\b(?:warehouse|commercial)\s+(?:sta\.?\s*mesa|novaliches|makati|valenzuela|caloocan)\b/i,
    /\bcalled\s+(?:warehouse|commercial\s+space|property)\s+owners?\s+to\s+ask\s+for\s+availability\b/i,
  ];

  if (propertyListingPatterns.some((re) => re.test(raw))) return true;

  const nonHandoverPatterns: RegExp[] = [
    /\b(?:clean(?:ed|ing)?|sweep|swept|mop(?:ped|ping)?|wash(?:ed|ing)?|disinfect(?:ed|ing)?|wipe[ds]?)\b.*\b(?:office|area|workstation|kitchen|pantry|dishes|lockers?|storage|trash|garbage|table|floor|board\s*room)\b/i,
    /\b(?:threw|throw|dispos(?:e|ed|ing))\b.*\b(?:trash|garbage|waste|papers?)\b/i,
    /^(?:helped?\s+)?(?:get|bring|carry|move|collect(?:ed)?|return(?:ed)?|cut\s+and\s+attach)\s+(?:the\s+)?(?:bags?|pillows?|trash\s*can|ladder|parcels?|food|meals?|water|coffee|packages?|labels?)\b/i,
    /\b(?:safe\s+space|mental\s+health\s+talk|group\s+dance|christmas\s+decor|santa\s+decor|birthday|party|team\s+building)\b/i,
    /^(?:attended|participated?\s+(?:in|at)|joined|had\s+a?)\s+(?:the\s+|a\s+)?(?:orientation|meeting|general\s+meeting|marketing\s+meeting|mini\s+seminar|seminar|safe\s+space|talk|briefing)\b/i,
    /^meeting\s+with\b/i,
    /^helped?\s+with\s+(?:the\s+)?preparations?\s+for\s+(?:the\s+)?guests/i,
    /^assisted?\s+with\s+assigned\s+office\s+tasks\.?$/i,
    /^sorted?\s+papers\s+that\s+can\s+be\s+used\s+as\s+scratch/i,
    /^organized?\s+(?:the\s+)?(?:laptop\s+)?charger\s+cable/i,
    /^purchase\s+meals?\b/i,
    /^return\s+company\s+uniform/i,
    /^collect\s+all\s+interns['’]?\s+gcash/i,
    /^getting\s+parcel\b/i,
    /^received\s+parcels?\b/i,
    /^studied\s+the\s+turnover\s+tasks/i,
    /^welcoming\s+and\s+assisting\s+the\s+client/i,
    /^assisting\s+the\s+(?:new\s+)?interns?\.?$/i,
    /^up\s+messenger\s+concerns/i,
    /\b(?:aircon\s+concern|raise\s+aircon)\b/i,
    /\b(?:car|passenger\s+mirror|sweet\s+sticker|mirror\s+of\s+sir)\b/i,
    /^prepared\s+my\s+jira/i,
    /\bphotocopy(?:ing)?\b/i,
  ];

  if (nonHandoverPatterns.some((re) => re.test(raw))) return true;

  if (
    /\b(?:posting|posted|compil(?:e|ed|ing)\s+listings?|property\s+listing|clients?\s+inquir|customer\s+inquir|clients['’]?\s+inquir)\b/i.test(lower) &&
    !/(?:console|automated|automation|system|tracker|schedule\s+system|marketing\s+video|pubmat|caption|reel|website|blog)/i.test(lower)
  ) {
    return true;
  }

  return false;
}

function polishTaskSentence(raw: string): string {
  let s = raw
    .replace(/\s+/g, ' ')
    .replace(/^[-*•\d.)\s]+/, '')
    .trim();

  if (!s) return '';

  const letters = s.replace(/[^a-zA-Z]/g, '');
  const upperLetters = s.replace(/[^A-Z]/g, '');
  if (letters.length >= 8 && upperLetters.length / letters.length > 0.78) {
    s = s.toLowerCase();
  }

  const replacements: [RegExp, string][] = [
    [/^(?:started|start|continued|continue|continuing|working\s+on|worked\s+on|finishing|finished|done)\s+(?:to\s+|with\s+)?/i, ''],
    [/^help(?:ed)?\s+(?:with\s+|to\s+|in\s+)?/i, 'Assisting with '],
    [/^assist(?:ed)?\s+(?:ma'?am|sir)\s+[a-z]+\s+(?:in|with)\s+/i, 'Assisting with '],
    [/^go\s+to\s+admin\s+to\s+/i, 'Coordinating with the Administration Office to '],
    [/\balpha\s+premier\s+group(?:\s+of\s+companies)?/gi, 'Alpha Premier Group of Companies'],
    [/\balpha\s+premier\s+realty/gi, 'Alpha Premier Realty'],
    [/\balpha\s+premier\s+construction/gi, 'Alpha Premier Construction'],
    [/\balpha\s+premier\b/gi, 'Alpha Premier'],
    [/\b88\s*prime\b/gi, '88Prime'],
    [/\balta\s+venture\b/gi, 'Alta Venture'],
    [/\bluxe\s+prime\s+realty\b/gi, 'Luxe Prime Realty'],
    [/\bdynamic\s+tree(?:\s+multimedia\s+services)?\b/gi, 'Dynamic Tree Multimedia Services'],
    [/\bapg\b/gi, 'APG'],
    [/\bapc\b/gi, 'APC'],
    [/\bfigma\b/gi, 'Figma'],
    [/\bcanva\b/gi, 'Canva'],
    [/\bgithub\b/gi, 'GitHub'],
    [/\bfacebook\b/gi, 'Facebook'],
    [/\bfb\b/gi, 'Facebook'],
    [/\bgmail\b/gi, 'Gmail'],
    [/\bviber\b/gi, 'Viber'],
    [/\bgdrive\b/gi, 'Google Drive'],
    [/\bgoogle\s+docs?\b/gi, 'Google Docs'],
    [/\bms\s+word\b/gi, 'MS Word'],
    [/\bpowerpoint\b/gi, 'PowerPoint'],
    [/\brfid\b/gi, 'RFID'],
    [/\bdtr\b/gi, 'DTR'],
    [/\b201\s+files?\b/gi, '201 Files'],
    [/\bhr\b/gi, 'HR'],
    [/\bit\b/gi, 'IT'],
    [/\bui\/ux\b/gi, 'UI/UX'],
    [/\bui\b/gi, 'UI'],
    [/\bqr\b/gi, 'QR'],
    [/\btv\b/gi, 'TV'],
    [/\bgc\b/gi, 'Group Chat'],
    [/\bgcs\b/gi, 'Group Chats'],
    [/\bpubmat(s?)\b/gi, 'publication material$1'],
    [/\bvid(?:eo)?\s+inspo\b/gi, 'video content references'],
    [/\bvideoshoot\b/gi, 'video shoot'],
    [/\bphotoshoot\b/gi, 'photo shoot'],
    [/\bwebsite's\s+revision(s?)\b/gi, 'website revision$1'],
    [/\.\.+/g, '.'],
  ];

  for (const [re, rep] of replacements) {
    s = s.replace(re, rep);
  }
  s = s
    .replace(/\bpcs?\b/gi, (m: string) => m.toUpperCase())
    .replace(/\bsir\s+([a-z])/gi, (_: string, ch: string) => `Sir ${ch.toUpperCase()}`)
    .replace(/\bma'?am\s+([a-z])/gi, (_: string, ch: string) => `Ma'am ${ch.toUpperCase()}`);

  s = s.replace(/\s+/g, ' ').trim();
  if (!s) return '';

  s = s.charAt(0).toUpperCase() + s.slice(1);
  if (!/[.!?]$/.test(s)) {
    s = `${s}.`;
  }
  return s;
}

function toTitleCaseName(upperName: string): string {
  return upperName
    .trim()
    .split(/\s+/)
    .map((word) => {
      if (word.length <= 2 && /^[A-Z]+$/.test(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
}

type RoleSignal = 'IT' | 'Marketing' | 'Admin/HR' | 'Operations';

interface ResponsibilityRule {
  key: string;
  roleSignal: RoleSignal;
  match: (text: string) => boolean;
  synthesize: (matchedTasks: TaskRecord[]) => string;
}

function extractMentionedSites(texts: string[]): string[] {
  const joined = texts.join(' \n ');
  const catalog: [RegExp, string][] = [
    [/\balpha\s+premier\s+group(?:\s+of\s+companies)?(?:\s+main)?\b|\bapg\s+main\b/i, 'APG Main Website'],
    [/\balpha\s+premier\s+realty\b/i, 'Alpha Premier Realty Website'],
    [/\balpha\s+premier\s+construction\b|\bapc\b/i, 'Alpha Premier Construction Website'],
    [/\balta\s+venture\b/i, 'Alta Venture Website'],
    [/\b88\s*prime\b/i, '88Prime Website'],
    [/\bluxe\s+prime\s+realty\b/i, 'Luxe Prime Realty Website'],
    [/\bdynamic\s+tree\b/i, 'Dynamic Tree Multimedia Website'],
    [/\bvirtual\s+office\b/i, 'Virtual Office'],
    [/\bcareer\s+page\b/i, 'Company Career Page'],
    [/\bblog\s+section\b/i, 'Website Blog Section'],
  ];

  const found: string[] = [];
  for (const [re, label] of catalog) {
    if (re.test(joined) && !found.includes(label)) {
      found.push(label);
    }
  }
  return found;
}

const RESPONSIBILITY_RULES: ResponsibilityRule[] = [
  {
    key: 'website_ui_dev',
    roleSignal: 'IT',
    match: (t) =>
      /\b(?:website|web\s*design|figma|prototype|alta\s+venture|88\s*prime|luxe\s+prime|dynamic\s+tree|career\s+page|blog\s+section|hosting|repository|coding\s+environment|frontend|backend)\b/i.test(t) &&
      !/\bupload(?:ing)?\s+properties\s+in\s+website\b/i.test(t) &&
      !/\bid\s+maker\s+system\b/i.test(t),
    synthesize: (matched) => {
      const texts = matched.map((m) => m.task);
      const joined = texts.join(' ');
      const sites = extractMentionedSites(texts);
      const hasDesign = /\bfigma|prototype|ui\/ux|ui\b|web\s*design|design/i.test(joined);
      const hasDev = /\bcod(?:e|ing)|develop|revision|backend|frontend|repository|bug|polish|hosting/i.test(joined);
      const hasProposal = /\bpresentation|proposal\b/i.test(joined);

      const target =
        sites.length > 0 ? `the ${joinNaturalList(sites.slice(0, 4))}` : 'company websites';

      let primary: string;
      if (hasDesign && hasDev) {
        primary = `Managing and updating the UI design, development, and revisions of ${target}.`;
      } else if (hasDesign) {
        primary = `Designing and updating website UI layouts and Figma prototypes for ${target}.`;
      } else {
        primary = `Developing, revising, and maintaining ${target}.`;
      }

      if (hasProposal) {
        return `${primary} Preparing website revision proposals and presentation updates for management review.`;
      }
      return primary;
    },
  },

  {
    key: 'attendance_system',
    roleSignal: 'IT',
    match: (t) =>
      /\b(?:attendance\s+(?:monitoring\s+)?system|alpha\s+premier\s+attendance|registered\s+the\s+ids\s+for\s+all|attendance\s+sheet|daily\s+attendance\s+in\s+the\s+spreadsheet|encoded\s+the\s+new\s+it\s+interns['’]?\s+name\s+on\s+the\s+attendance)\b/i.test(t),
    synthesize: (matched) => {
      const joined = matched.map((m) => m.task).join(' ');
      const isSystemDev = /\bsystem|corrections|alpha\s+premier\s+attendance|registered\s+the\s+ids\b/i.test(joined);
      if (isSystemDev) {
        return 'Managing, updating, and maintaining the Alpha Premier Attendance System. Handling intern and employee ID registration and system revisions.';
      }
      return 'Updating and monitoring daily intern attendance records and encoding new intern entries in the attendance tracker.';
    },
  },

  {
    key: 'internal_automation_systems',
    roleSignal: 'IT',
    match: (t) =>
      /\b(?:posting\s+console|automated\s+posting|automation|tallying\s+new\s+listings|logbook\s+system|id\s+maker\s+system|gemini\s+ai|listing\s+workflow|working\s+systems|it\s+admin\s+leader)\b/i.test(t),
    synthesize: (matched) => {
      const joined = matched.map((m) => m.task).join(' ');
      const systems: string[] = [];
      if (/posting\s+console|automated\s+posting/i.test(joined)) systems.push('APG Automated Posting Console');
      if (/logbook/i.test(joined)) systems.push('Office Logbook System');
      if (/id\s+maker/i.test(joined)) systems.push('ID Maker System');
      if (/tallying|automation/i.test(joined)) systems.push('Automated Listing Tallying Workflow');
      if (/gemini|ai/i.test(joined)) systems.push('AI Listing Matching Workflow');

      if (systems.length > 0) {
        return `Developing, testing, and maintaining internal tools including the ${joinNaturalList(systems)}.`;
      }
      return 'Developing, testing, and maintaining internal company systems and workflow automations.';
    },
  },

  {
    key: 'rfid_ids_qr',
    roleSignal: 'IT',
    match: (t) =>
      /\b(?:rfid|qr\s*code|id\s+card|intern\s+id|id\s+for\s+(?:new\s+)?intern|id\s+for\s+electrician|make\s+ids?|assembled?\s+id|creating\s+\d*\s*ids?)\b/i.test(t),
    synthesize: (matched) => {
      const joined = matched.map((m) => m.task).join(' ');
      const parts: string[] = [];
      if (/rfid/i.test(joined)) parts.push('RFID cards');
      if (/\bid\b|ids\b/i.test(joined)) parts.push('company ID cards');
      if (/qr/i.test(joined)) parts.push('QR codes');
      const scope = parts.length > 0 ? joinNaturalList(parts) : 'company IDs and RFID cards';
      return `Designing, preparing, and assembling ${scope} for interns and staff.`;
    },
  },

  {
    key: 'website_property_upload',
    roleSignal: 'Operations',
    match: (t) =>
      /\b(?:upload(?:ing)?\s+properties\s+in\s+website|website\s+upload\s+listing|google\s+presence)\b/i.test(t),
    synthesize: (matched) => {
      const joined = matched.map((m) => m.task).join(' ');
      if (/google\s+presence/i.test(joined)) {
        return 'Uploading and maintaining active property listings on the company website and updating the company Google Business profile.';
      }
      return 'Uploading and maintaining active property listings on the official company website.';
    },
  },

  {
    key: 'daily_progress_report',
    roleSignal: 'Admin/HR',
    match: (t) => /\b(?:daily\s+progress\s+report|update\s+the\s+daily\s+progress)\b/i.test(t),
    synthesize: () =>
      'Preparing, updating, and maintaining the company Daily Progress Report documentation.',
  },

  {
    key: 'dtr_payroll',
    roleSignal: 'Admin/HR',
    match: (t) => /\b(?:payroll|dtr)\b/i.test(t),
    synthesize: (matched) => {
      const joined = matched.map((m) => m.task).join(' ');
      const hasDtr = /\bdtr\b/i.test(joined);
      const hasPayroll = /\bpayroll\b/i.test(joined);
      if (hasDtr && hasPayroll) {
        return 'Checking and computing daily time records (DTR) and assisting with payroll preparation and monitoring.';
      }
      if (hasPayroll) {
        return 'Assisting with payroll preparation, verification, and account monitoring.';
      }
      return 'Checking, verifying, and computing intern and employee daily time records (DTR).';
    },
  },

  {
    key: 'expenses_banking',
    roleSignal: 'Admin/HR',
    match: (t) =>
      /\b(?:expenses?\s+monitoring|cash\s+receipts?|cash\s+vouchers?|check(?:ing)?\s+account|deposit(?:ed)?\s+a?\s*check|bank\s+record|aub|receipts?\s+in\s+record|cheques?)\b/i.test(t),
    synthesize: (matched) => {
      const joined = matched.map((m) => m.task).join(' ');
      const hasExpenses = /expenses|receipt|voucher/i.test(joined);
      const hasBanking = /bank|deposit|aub|check|cheque/i.test(joined);
      if (hasExpenses && hasBanking) {
        return 'Monitoring office expenses, recording cash vouchers and receipts, and coordinating bank updates and check deposits.';
      }
      if (hasBanking) {
        return 'Coordinating company banking updates, account monitoring, and check deposit transactions.';
      }
      return 'Monitoring office expenses and maintaining organized records of cash vouchers and receipts.';
    },
  },

  {
    key: 'hr_recruitment',
    roleSignal: 'Admin/HR',
    match: (t) =>
      /\b(?:interview(?:ed|ing)?\s+(?:an?\s+|the\s+|new\s+|walk-in\s+|possible\s+)?(?:intern|applicant|marketing)|hr\s*jheane|intern\s+applicants?|exit\s+interview|final\s+assessment\s+of\s+the\s+intern|oriented?\s+ma'am|assist(?:ed|ing)?\s+(?:the\s+)?new\s+intern|rescheduling\s+the\s+interview|canva\s+presentation\s+for\s+the\s+orientation)\b/i.test(t),
    synthesize: (matched) => {
      const joined = matched.map((m) => m.task).join(' ');
      const hasHrEmail = /hr\s*jheane/i.test(joined);
      const hasOnboarding = /orient|new\s+intern/i.test(joined);
      const hasExit = /exit\s+interview/i.test(joined);

      const secondParts: string[] = [];
      if (hasHrEmail) secondParts.push('HR Jheane email correspondence');
      if (hasOnboarding) secondParts.push('new intern orientation');
      if (hasExit) secondParts.push('exit interviews');

      const base = 'Coordinating intern applicant screening, interview scheduling, and assessments.';
      if (secondParts.length > 0) {
        const extra = joinNaturalList(secondParts);
        return `${base} Assisting with ${extra}.`;
      }
      return base;
    },
  },

  {
    key: 'hr_201_files',
    roleSignal: 'Admin/HR',
    match: (t) =>
      /\b(?:201\s+files?|documents?\s+of\s+the\s+new\s+interns|stamping\s+the\s+contract|acceptance\s+of\s+resignation|intern\s+(?:class\s+)?schedule)\b/i.test(t),
    synthesize: () =>
      'Organizing and maintaining intern 201 files, class schedules, and onboarding or contract documentation.',
  },

  {
    key: 'viber_client_tracker',
    roleSignal: 'Operations',
    match: (t) =>
      /\b(?:viber|gc\s+tracker|clients?\s+tracker|create(?:d|ing)?\s+(?:a\s+)?gcs?\s+(?:for|to)\s+(?:the\s+)?clients?|follow-?up\s+clients)\b/i.test(t),
    synthesize: () =>
      'Creating and managing Clients Viber group chats and keeping the client tracker updated.',
  },

  {
    key: 'social_email_accounts',
    roleSignal: 'Operations',
    match: (t) =>
      /\b(?:monitor\s+apg\s+gmail|manage\s+apg\s+facebook\s+page|answer(?:ed)?\s+client\s+inquiries\s+on\s+alpha\s+fb\s+page|active\s+and\s+working\s+accounts|creat(?:e|ed|ing)\s+(?:new\s+)?(?:fb|facebook)\s+accounts?|spam\s+messages)\b/i.test(t),
    synthesize: (matched) => {
      const joined = matched.map((m) => m.task).join(' ');
      const channels: string[] = [];
      if (/gmail/i.test(joined)) channels.push('APG Gmail inbox');
      if (/facebook\s+page|alpha\s+fb\s+page/i.test(joined)) channels.push('APG Facebook Page messages');
      if (/active\s+and\s+working\s+accounts|(?:fb|facebook)\s+accounts?/i.test(joined)) {
        channels.push('active company social media accounts');
      }
      const target = channels.length > 0 ? joinNaturalList(channels) : 'company social media and email accounts';
      return `Managing and monitoring ${target} to ensure smooth daily operations.`;
    },
  },

  {
    key: 'marketing_video_production',
    roleSignal: 'Marketing',
    match: (t) =>
      /\b(?:video|script|voice\s*-?\s*over|vo\b|photoshoot|photo\s+op|videoshoot|visual\s+direction|camera\s+rental|concepts?\s+for\s+video|marketing\s+content|avp\s+advertisement|who\s+are\s+we|one\s*-?\s*stop\s+shop|what\s+we\s+offer|realty\s+promot|lighting\s+setup)\b/i.test(t),
    synthesize: (matched) => {
      const joined = matched.map((m) => m.task).join(' ');
      const hasPlanning = /script|concept|visual\s+direction/i.test(joined);
      const hasShoot = /shoot|photo\s+op|lighting|production\s+crew|camera|videographer/i.test(joined);
      const hasEdit = /edit(?:ed|ing)?\s+.*video|revision\s+of\s+video|voice\s*-?\s*over|vo\b/i.test(joined);

      if (hasPlanning && hasEdit && hasShoot) {
        return 'Writing video scripts, planning visual concepts, and supporting company photo and video shoots. Handling video editing, voice-overs, and final campaign revisions.';
      }
      if (hasPlanning && hasShoot) {
        return 'Writing video scripts, developing creative concepts, and supporting company photo and video shoots.';
      }
      if (hasEdit && hasShoot) {
        return 'Supporting company photo and video shoots and handling video editing, voice-overs, and revisions.';
      }
      if (hasPlanning && hasEdit) {
        return 'Writing marketing video scripts and handling video editing, voice-overs, and campaign revisions.';
      }
      if (hasEdit) {
        return 'Editing company promotional videos, recording voice-overs, and applying campaign revisions.';
      }
      if (hasShoot) {
        return 'Supporting company photo and video shoot setups, lighting, and on-site production.';
      }
      return 'Planning marketing video concepts, writing scripts, and supporting promotional campaigns.';
    },
  },

  {
    key: 'graphic_design_pubmats',
    roleSignal: 'Marketing',
    match: (t) =>
      /\b(?:pubmat|poster|directional\s+map|caption\s+for\s+posting|graphics?|powerpoint\s+presentation\s+for\s+the\s+websites)\b/i.test(t),
    synthesize: () =>
      'Designing promotional posters, publication materials, and marketing visuals for company campaigns.',
  },

  {
    key: 'it_hardware_network',
    roleSignal: 'IT',
    match: (t) =>
      /\b(?:tp\s*-?\s*link|deco\s+router|internet\s+provider|pldt|radius|assemble\s+(?:the\s+)?(?:laptop|tv|wires)|set\s*up\s+tv|arrange\s+the\s+tv|tv\s+repair|forgotten\s+pc\s+password|reformat\s+.*pcs?|printer|printing\s+issues|ipad)\b/i.test(t),
    synthesize: (matched) => {
      const joined = matched.map((m) => m.task).join(' ');
      const hasNetwork = /router|internet|pldt|radius/i.test(joined);
      const hasWorkstation = /tv|laptop|pc|pcs|reformat|ipad|printer|printing|wires/i.test(joined);
      if (hasNetwork && hasWorkstation) {
        return 'Setting up and troubleshooting office PCs, printers, and TV displays. Managing office router configurations and internet provider coordination.';
      }
      if (hasNetwork) {
        return 'Managing office network router setup and coordinating with internet service providers.';
      }
      return 'Setting up, reformatting, and troubleshooting office PCs, printers, and TV displays.';
    },
  },

  {
    key: 'office_signage_equipment',
    roleSignal: 'IT',
    match: (t) =>
      /\b(?:strip\s+lights?|led\s+strip|signage|elanco|chandelier|filing\s+cabinets?)\b/i.test(t),
    synthesize: () =>
      'Assisting with office signage, lighting installations, and physical workspace equipment setup.',
  },

  {
    key: 'admin_permits_ocular',
    roleSignal: 'Admin/HR',
    match: (t) => /\b(?:gate\s*pass|work\s+permit|ocular\s+form)\b/i.test(t),
    synthesize: (matched) => {
      const joined = matched.map((m) => m.task).join(' ');
      const hasPermits = /gate\s*pass|work\s+permit/i.test(joined);
      const hasOcular = /ocular\s+form/i.test(joined);
      if (hasPermits && hasOcular) {
        return 'Processing building gate passes and work permits with the administration office, and keeping ocular forms updated.';
      }
      if (hasOcular) {
        return 'Preparing and maintaining client ocular visit forms and related documentation.';
      }
      return 'Processing building gate passes and work permits with the administration office.';
    },
  },

  {
    key: 'master_property_docs',
    roleSignal: 'Admin/HR',
    match: (t) =>
      /\b(?:ms\s+word|list\s+of\s+properties|update\s+the\s+page\s+of\s+the\s+sold\s+properties)\b/i.test(t),
    synthesize: () =>
      'Maintaining the master list of active and sold properties in MS Word.',
  },
];

function tokenizeForSimilarity(text: string): Set<string> {
  const stop = new Set([
    'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'over', 'about',
    'their', 'our', 'your', 'her', 'his', 'all', 'new', 'task', 'tasks', 'work',
    'working', 'worked', 'help', 'helped', 'assist', 'assisted', 'make', 'made',
    'create', 'created', 'update', 'updated', 'sir', 'maam', 'ma', 'am',
  ]);
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !stop.has(w))
  );
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function formatIsoReadable(iso: string): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${months[m - 1]} ${d}, ${y}`;
}

export function compileInternTurnover(
  internIdentifier: string,
  allTasks: TaskRecord[],
  internDirectory: InternProfile[] = []
): CompiledTurnoverResult {
  const profile = findInternProfile(internDirectory, internIdentifier);
  const targetDisplay = (profile?.display_name || internIdentifier).trim().toUpperCase();
  const targetEmpNo = (profile?.employee_no || '').trim().toUpperCase();

  const internTasks = allTasks
    .filter((t) => {
      if (targetEmpNo && t.employeeNo && t.employeeNo.trim().toUpperCase() === targetEmpNo) {
        return true;
      }
      return t.assignedPerson.trim().toUpperCase() === targetDisplay;
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  const firstDate = internTasks[0]?.date || '';
  const lastDate = internTasks[internTasks.length - 1]?.date || '';
  const dateRangeLabel =
    firstDate && lastDate
      ? firstDate === lastDate
        ? formatIsoReadable(firstDate)
        : `${formatIsoReadable(firstDate)} – ${formatIsoReadable(lastDate)}`
      : 'No logs recorded yet';

  const qualifying = internTasks.filter((t) => !isRoutineOrNonTurnoverTask(t));

  const ruleMatches = new Map<string, TaskRecord[]>();
  const unbucketed: TaskRecord[] = [];

  for (const task of qualifying) {
    let matchedAny = false;
    for (const rule of RESPONSIBILITY_RULES) {
      if (rule.match(task.task)) {
        const arr = ruleMatches.get(rule.key) || [];
        arr.push(task);
        ruleMatches.set(rule.key, arr);
        matchedAny = true;
        break;
      }
    }
    if (!matchedAny) {
      unbucketed.push(task);
    }
  }

  const rows: TurnoverRow[] = [];
  const roleScores: Record<RoleSignal, number> = {
    IT: 0,
    Marketing: 0,
    'Admin/HR': 0,
    Operations: 0,
  };

  const sortedRules = RESPONSIBILITY_RULES.filter(
    (r) => (ruleMatches.get(r.key)?.length || 0) > 0
  ).sort(
    (a, b) => (ruleMatches.get(b.key)?.length || 0) - (ruleMatches.get(a.key)?.length || 0)
  );

  for (const rule of sortedRules) {
    const matched = ruleMatches.get(rule.key) || [];
    roleScores[rule.roleSignal] += matched.length;
    rows.push({
      id: makeId('tr'),
      jobTask: rule.synthesize(matched),
      turnoverTo: '',
    });
  }

  const keptUnbucketed: { text: string; tokens: Set<string>; count: number }[] = [];
  const substantiveSignal =
    /\b(?:system|website|prototype|report|tracker|database|credential|canva|figma|spreadsheet|excel|inventory|permit|contract|ocular|presentation|template|manual|guide|form|policy|audit|workflow)\b/i;

  for (const task of unbucketed) {
    const polished = polishTaskSentence(task.task);
    if (!polished || polished.length < 22 || polished.length > 140) continue;
    const tokens = tokenizeForSimilarity(polished);
    if (tokens.size < 3) continue;
    if (!substantiveSignal.test(polished)) continue;

    const existing = keptUnbucketed.find((item) => jaccardSimilarity(item.tokens, tokens) >= 0.45);
    if (existing) {
      existing.count++;
      if (polished.length > existing.text.length && polished.length <= 125) {
        existing.text = polished;
      }
    } else {
      keptUnbucketed.push({ text: polished, tokens, count: 1 });
    }
  }

  const maxExtras = rows.length >= 5 ? 0 : Math.min(2, Math.max(0, 5 - rows.length));
  const topUnbucketed = keptUnbucketed
    .sort((a, b) => b.count - a.count || a.text.length - b.text.length)
    .slice(0, maxExtras);

  for (const item of topUnbucketed) {
    rows.push({
      id: makeId('tr'),
      jobTask: item.text,
      turnoverTo: '',
    });
  }

  if (rows.length === 0) {
    rows.push({
      id: makeId('tr'),
      jobTask: 'Document key project handovers, ongoing responsibilities, and shared access details.',
      turnoverTo: '',
    });
  }

  let inferredRole = 'Intern Associate';
  const sortedRoles = (Object.entries(roleScores) as [RoleSignal, number][]).sort(
    (a, b) => b[1] - a[1]
  );
  const [topRole, topScore] = sortedRoles[0];
  const [secondRole, secondScore] = sortedRoles[1];

  if (topScore > 0) {
    if (
      topRole === 'IT' &&
      secondRole === 'Marketing' &&
      secondScore >= Math.max(2, topScore * 0.35)
    ) {
      inferredRole = 'IT / Marketing Associate';
    } else if (topRole === 'IT') {
      inferredRole = 'IT Associate';
    } else if (topRole === 'Marketing') {
      inferredRole = 'Marketing Associate';
    } else if (topRole === 'Admin/HR') {
      inferredRole = 'Admin & HR Associate';
    } else {
      inferredRole = 'Operations & Marketing Associate';
    }
  }

  const resolvedFullName =
    profile?.full_name?.trim() || toTitleCaseName(targetDisplay);
  const resolvedRole =
    profile?.role?.trim() && profile.role.trim().toLowerCase() !== 'intern'
      ? profile.role.trim()
      : profile?.role?.trim() || inferredRole;

  return {
    employeeNo: profile?.employee_no || '',
    displayName: targetDisplay,
    fullName: resolvedFullName,
    role: resolvedRole,
    rows,
    totalLogsScanned: internTasks.length,
    qualifyingLogsCount: qualifying.length,
    dateRangeLabel,
  };
}
