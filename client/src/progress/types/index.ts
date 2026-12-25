export type TaskStatus = 'In progress' | 'Blocked' | 'Completed';

export type InternStatus = 'Active' | 'Completed';

export interface InternProfile {
  employee_no: string;
  full_name: string;
  display_name: string;
  role: string;
  status: InternStatus;
  user_id?: string;
  /** 'onboard': APG Onboard lists them, so their full name, role and APG ID follow Onboard (roster.ts › mergeRoster). */
  source?: 'apbackup' | 'legacy' | 'custom' | 'onboard';
  /**
   * Who archived them last: HR in Manage interns ('here'), which stands, or Onboard's roster, which may bring them back.
   * Missing on those archived before this was kept.
   */
  archived_by?: 'here' | 'onboard';
}

export interface TaskRecord {
  id: string;
  year: number;
  month: number;
  day: number;
  date: string;
  assignedPerson: string;
  employeeNo?: string;
  task: string;
  time: string;
  inquiriesCount: number;
  listingsCount: number;
  status: TaskStatus;
  details?: string[];
}

export interface MonthSummary {
  year: number;
  month: number;
  totalTasks: number;
  inProgressCount: number;
  blockedCount: number;
  completedCount: number;
  totalInquiries: number;
  totalListings: number;
}

export type Department = 'Marketing' | 'IT' | 'Admin & HR' | 'Operations' | 'Executive';

export type TaskCategory =
  | 'Listings & Inquiries'
  | 'Social Media Posting'
  | 'Drive & Catalog'
  | 'Ocular Visit'
  | 'Banking & Finance'
  | 'Admin & 201 Files'
  | 'DTR & Payroll'
  | 'IT & Hardware'
  | 'Office Logistics & Cleaning'
  | 'Content & Marketing Video'
  | 'Safe Space & Team Activity'
  | 'General Task';

export interface TeamMember {
  id: string;
  name: string;
  prefix: 'SIR' | 'MA\'AM' | 'MS.' | 'MR.' | string;
  role: string;
  department: Department;
  isIntern: boolean;
  avatarColor: string;
  assignedAccounts?: string[];
  isCustom?: boolean;
}

export interface TaskItem {
  id: string;
  date: string;
  memberId: string;
  title: string;
  category: TaskCategory;
  details?: string[];
  time?: string;
  status: TaskStatus | string;
  listingsCount?: number;
  inquiriesCount?: number;
  notes?: string;
  isGroupTask?: boolean;
  groupMembers?: string[];
}

export interface PostingScheduleSlot {
  id: string;
  team: 'WAREHOUSE TEAM' | 'COMMERCIAL SPACE TEAM' | 'OFFICE SPACE TEAM' | 'ALL' | string;
  type: 'Posting' | 'Joining' | string;
  time: string;
  status: TaskStatus | string;
  completedBy?: string;
}

export interface CleaningDuty {
  id: string;
  groupName: string;
  area: string;
  assignedMemberIds: string[];
  status: TaskStatus | string;
  notes?: string;
}

export interface OcularVisit {
  id: string;
  date: string;
  property: string;
  location: string;
  clientName?: string;
  assignedMemberIds: string[];
  time: string;
  status: TaskStatus | string;
  notes?: string;
}

export interface DailyReportConfig {
  date: string;
  remindersText: string;
  preparedByName: string;
  preparedByTitle: string;
  preparedByPrefix: string;
  includeGroupTasks: boolean;
  includePostingTimetable: boolean;
}

export interface TurnoverSubDetail {
  id: string;
  label: string;
  value: string;
}

export interface TurnoverRow {
  id: string;
  jobTask: string;
  subDetails?: TurnoverSubDetail[];
  turnoverTo: string;
}

export interface InternTurnoverDocument {
  internKey: string;
  employeeNo?: string;
  fullName: string;
  role: string;
  rows: TurnoverRow[];
  updatedAt: string;
  isSavedDraft: boolean;
}
