/*
 * Demo data for the AURIC Workspace prototype.
 * Everything here is fictional and illustrative: the client (Halden Hotels), the people and the
 * projects are invented to show the experience, not taken from any real engagement.
 */

export const TODAY = '2026-11-14';

export type Member = { id: string; name: string; initials: string; role: string };
export type PhaseStatus = 'done' | 'active' | 'next';
export type Phase = { name: string; status: PhaseStatus; from: string; to: string };
export type Task = { title: string; owner: string; phase: string; done: boolean; due: string };
export type Milestone = { title: string; date: string; done: boolean };
export type Revision = { date: string; who: string; change: string };

export type ProjectStatus = 'on-track' | 'in-review' | 'waiting' | 'complete';

export type Project = {
  id: string;
  name: string;
  category: string;
  status: ProjectStatus;
  progress: number;
  start: string;
  due: string;
  milestone: string;
  team: { id: string; responsibility: string }[];
  summary: string;
  objectives: string[];
  phases: Phase[];
  tasks: Task[];
  milestones: Milestone[];
  revisions: Revision[];
};

export type DeliverableStatus = 'awaiting' | 'approved' | 'changes';
export type Version = { v: number; date: string; by: string; note: string };
export type Deliverable = {
  id: string;
  projectId: string;
  title: string;
  kind: 'Video' | 'Design' | 'Document' | 'Build';
  format: string;
  size: string;
  status: DeliverableStatus;
  versions: Version[];
};

export type RequestStatus = 'submitted' | 'in-progress' | 'awaiting-you' | 'done';
export type RequestType = 'Revision' | 'New task' | 'Extra service' | 'Support';
export type ClientRequest = {
  id: string;
  projectId: string;
  title: string;
  type: RequestType;
  detail: string;
  priority: 'Normal' | 'High';
  status: RequestStatus;
  created: string;
  preferred?: string;
  owner?: string;
  files: string[];
  log: { date: string; text: string }[];
};

export type Message = { from: string; at: string; text: string };
export type Thread = { id: string; projectId: string | null; title: string; messages: Message[] };

export type Activity = { at: string; who: string; text: string; projectId: string };
export type Notice = { id: string; at: string; text: string; href: string; read: boolean };

/** The signed-in client (fictional). */
export const CLIENT = {
  company: 'Halden Hotels',
  user: { id: 'rania', name: 'Rania Mostafa', initials: 'RM', role: 'Marketing Director' },
  since: '2026-03-02',
};

export const PEOPLE: Record<string, Member> = {
  sara: { id: 'sara', name: 'Sara Adel', initials: 'SA', role: 'Account lead' },
  omar: { id: 'omar', name: 'Omar Fathy', initials: 'OF', role: 'Design lead' },
  lina: { id: 'lina', name: 'Lina Haddad', initials: 'LH', role: 'Front-end engineer' },
  karim: { id: 'karim', name: 'Karim Badr', initials: 'KB', role: 'Back-end engineer' },
  youssef: { id: 'youssef', name: 'Youssef Nabil', initials: 'YN', role: 'Video producer' },
  nour: { id: 'nour', name: 'Nour Samir', initials: 'NS', role: 'Product designer' },
  rania: { id: 'rania', name: 'Rania Mostafa', initials: 'RM', role: 'Halden Hotels' },
};

export const PROJECTS: Project[] = [
  {
    id: 'booking',
    name: 'Booking website',
    category: 'Website · Development',
    status: 'on-track',
    progress: 58,
    start: '2026-09-07',
    due: '2026-12-18',
    milestone: 'Room pages and live availability',
    team: [
      { id: 'sara', responsibility: 'Your main contact, scope and schedule' },
      { id: 'omar', responsibility: 'Visual design and art direction' },
      { id: 'lina', responsibility: 'Front end, performance, accessibility' },
      { id: 'karim', responsibility: 'Booking engine and PMS connection' },
    ],
    summary:
      'A fast, direct-booking website for the three Halden properties, connected to the property management system so rooms and rates are always live.',
    objectives: [
      'Move 30% of bookings from travel agencies to direct within six months of launch',
      'Load any room page in under 1.5 seconds on a phone',
      'One booking flow for all three properties, in English and Arabic',
    ],
    phases: [
      { name: 'Discover', status: 'done', from: '2026-09-07', to: '2026-09-25' },
      { name: 'Design', status: 'done', from: '2026-09-28', to: '2026-10-23' },
      { name: 'Build', status: 'active', from: '2026-10-26', to: '2026-12-04' },
      { name: 'Launch', status: 'next', from: '2026-12-07', to: '2026-12-18' },
    ],
    tasks: [
      { title: 'Sitemap and content plan', owner: 'sara', phase: 'Discover', done: true, due: '2026-09-18' },
      { title: 'Booking flow wireframes', owner: 'omar', phase: 'Discover', done: true, due: '2026-09-25' },
      { title: 'Home and room page designs', owner: 'omar', phase: 'Design', done: true, due: '2026-10-16' },
      { title: 'Arabic layouts (right to left)', owner: 'omar', phase: 'Design', done: true, due: '2026-10-23' },
      { title: 'Home page build', owner: 'lina', phase: 'Build', done: true, due: '2026-11-06' },
      { title: 'Room pages with live availability', owner: 'lina', phase: 'Build', done: false, due: '2026-11-20' },
      { title: 'PMS rates and inventory sync', owner: 'karim', phase: 'Build', done: false, due: '2026-11-27' },
      { title: 'Payment and confirmation emails', owner: 'karim', phase: 'Build', done: false, due: '2026-12-04' },
      { title: 'Speed and accessibility pass', owner: 'lina', phase: 'Launch', done: false, due: '2026-12-11' },
      { title: 'Go live and handover', owner: 'sara', phase: 'Launch', done: false, due: '2026-12-18' },
    ],
    milestones: [
      { title: 'Design signed off', date: '2026-10-23', done: true },
      { title: 'Home page on staging', date: '2026-11-06', done: true },
      { title: 'Room pages on staging', date: '2026-11-20', done: false },
      { title: 'Booking end to end', date: '2026-12-04', done: false },
      { title: 'Launch', date: '2026-12-18', done: false },
    ],
    revisions: [
      { date: '2026-11-11', who: 'lina', change: 'Home page v2 on staging: new hero and property switcher' },
      { date: '2026-11-04', who: 'omar', change: 'Room gallery redesigned after your feedback' },
      { date: '2026-10-23', who: 'rania', change: 'Approved final designs (v3)' },
      { date: '2026-10-14', who: 'omar', change: 'Designs v2: calmer palette, larger photography' },
    ],
  },
  {
    id: 'film',
    name: 'Brand film',
    category: 'Video · Brand',
    status: 'in-review',
    progress: 82,
    start: '2026-09-21',
    due: '2026-11-28',
    milestone: 'Final cut review',
    team: [
      { id: 'sara', responsibility: 'Your main contact, scope and schedule' },
      { id: 'youssef', responsibility: 'Direction, edit and color' },
      { id: 'omar', responsibility: 'Titles and motion graphics' },
    ],
    summary:
      'A 90-second film for the Halden brand, with 30 and 15-second cut-downs for social and the website hero.',
    objectives: [
      'One master film that works on the website, in sales decks and at events',
      'Vertical cut-downs ready for Instagram and TikTok',
    ],
    phases: [
      { name: 'Script', status: 'done', from: '2026-09-21', to: '2026-10-02' },
      { name: 'Shoot', status: 'done', from: '2026-10-12', to: '2026-10-16' },
      { name: 'Edit', status: 'done', from: '2026-10-19', to: '2026-11-13' },
      { name: 'Review', status: 'active', from: '2026-11-13', to: '2026-11-21' },
      { name: 'Deliver', status: 'next', from: '2026-11-23', to: '2026-11-28' },
    ],
    tasks: [
      { title: 'Script and shot list', owner: 'youssef', phase: 'Script', done: true, due: '2026-10-02' },
      { title: 'Two-day shoot at Halden Marina', owner: 'youssef', phase: 'Shoot', done: true, due: '2026-10-16' },
      { title: 'Rough cut', owner: 'youssef', phase: 'Edit', done: true, due: '2026-10-30' },
      { title: 'Color grade and sound mix', owner: 'youssef', phase: 'Edit', done: true, due: '2026-11-10' },
      { title: 'Titles and end card', owner: 'omar', phase: 'Edit', done: true, due: '2026-11-13' },
      { title: 'Final cut approval', owner: 'rania', phase: 'Review', done: false, due: '2026-11-18' },
      { title: '30s and 15s cut-downs', owner: 'youssef', phase: 'Deliver', done: false, due: '2026-11-26' },
      { title: 'Arabic subtitles', owner: 'youssef', phase: 'Deliver', done: false, due: '2026-11-28' },
    ],
    milestones: [
      { title: 'Shoot wrapped', date: '2026-10-16', done: true },
      { title: 'Rough cut shared', date: '2026-10-30', done: true },
      { title: 'Final cut v3 shared', date: '2026-11-13', done: true },
      { title: 'Your approval', date: '2026-11-18', done: false },
      { title: 'All cuts delivered', date: '2026-11-28', done: false },
    ],
    revisions: [
      { date: '2026-11-13', who: 'youssef', change: 'Final cut v3: shorter opening, new music bed' },
      { date: '2026-11-05', who: 'rania', change: 'Asked for a shorter opening and warmer grade' },
      { date: '2026-11-03', who: 'youssef', change: 'Cut v2 with color grade' },
    ],
  },
  {
    id: 'app',
    name: 'Guest app',
    category: 'Mobile app · Product design',
    status: 'waiting',
    progress: 24,
    start: '2026-10-19',
    due: '2027-02-26',
    milestone: 'Check-in flow prototype',
    team: [
      { id: 'sara', responsibility: 'Your main contact, scope and schedule' },
      { id: 'nour', responsibility: 'Product design and prototypes' },
      { id: 'karim', responsibility: 'Technical planning' },
    ],
    summary:
      'An iOS and Android app for Halden guests: mobile check-in, digital room key, in-stay requests and offers.',
    objectives: [
      'Cut front-desk check-in time by half',
      'Let guests ask for anything during their stay without calling reception',
    ],
    phases: [
      { name: 'Discover', status: 'done', from: '2026-10-19', to: '2026-11-06' },
      { name: 'Design', status: 'active', from: '2026-11-09', to: '2026-12-18' },
      { name: 'Build', status: 'next', from: '2027-01-04', to: '2027-02-12' },
      { name: 'Launch', status: 'next', from: '2027-02-15', to: '2027-02-26' },
    ],
    tasks: [
      { title: 'Guest interviews (8)', owner: 'nour', phase: 'Discover', done: true, due: '2026-10-30' },
      { title: 'Feature map and priorities', owner: 'sara', phase: 'Discover', done: true, due: '2026-11-06' },
      { title: 'Check-in flow prototype', owner: 'nour', phase: 'Design', done: false, due: '2026-11-20' },
      { title: 'Door-lock vendor confirmation', owner: 'rania', phase: 'Design', done: false, due: '2026-11-17' },
      { title: 'In-stay requests design', owner: 'nour', phase: 'Design', done: false, due: '2026-12-04' },
      { title: 'Technical architecture', owner: 'karim', phase: 'Design', done: false, due: '2026-12-18' },
    ],
    milestones: [
      { title: 'Research findings shared', date: '2026-11-06', done: true },
      { title: 'Check-in prototype', date: '2026-11-20', done: false },
      { title: 'Full app designs', date: '2026-12-18', done: false },
      { title: 'App store release', date: '2027-02-26', done: false },
    ],
    revisions: [
      { date: '2026-11-06', who: 'nour', change: 'Research findings and feature priorities shared' },
      { date: '2026-10-30', who: 'nour', change: 'Guest interview notes added' },
    ],
  },
  {
    id: 'identity',
    name: 'Identity refresh',
    category: 'Brand · Design',
    status: 'complete',
    progress: 100,
    start: '2026-03-02',
    due: '2026-05-15',
    milestone: 'Delivered',
    team: [
      { id: 'sara', responsibility: 'Your main contact' },
      { id: 'omar', responsibility: 'Identity design' },
    ],
    summary: 'A refreshed Halden logo, color system, type and brand guidelines for all three properties.',
    objectives: ['One identity across three properties', 'Guidelines any agency or printer can follow'],
    phases: [
      { name: 'Explore', status: 'done', from: '2026-03-02', to: '2026-03-27' },
      { name: 'Refine', status: 'done', from: '2026-03-30', to: '2026-04-24' },
      { name: 'Guidelines', status: 'done', from: '2026-04-27', to: '2026-05-15' },
    ],
    tasks: [
      { title: 'Three identity routes', owner: 'omar', phase: 'Explore', done: true, due: '2026-03-27' },
      { title: 'Chosen route refined', owner: 'omar', phase: 'Refine', done: true, due: '2026-04-24' },
      { title: 'Brand guidelines (64 pages)', owner: 'omar', phase: 'Guidelines', done: true, due: '2026-05-15' },
    ],
    milestones: [
      { title: 'Route chosen', date: '2026-03-27', done: true },
      { title: 'Guidelines delivered', date: '2026-05-15', done: true },
    ],
    revisions: [{ date: '2026-05-15', who: 'omar', change: 'Brand guidelines v1.0 delivered' }],
  },
];

export const DELIVERABLES: Deliverable[] = [
  {
    id: 'film-final',
    projectId: 'film',
    title: 'Brand film, final cut',
    kind: 'Video',
    format: 'MP4 · 4K · 1:32',
    size: '1.8 GB',
    status: 'awaiting',
    versions: [
      { v: 3, date: '2026-11-13', by: 'youssef', note: 'Shorter opening (8s → 4s), new music bed, warmer grade on the marina scenes.' },
      { v: 2, date: '2026-11-03', by: 'youssef', note: 'Color grade and sound mix.' },
      { v: 1, date: '2026-10-30', by: 'youssef', note: 'Rough cut.' },
    ],
  },
  {
    id: 'booking-home',
    projectId: 'booking',
    title: 'Home page on staging',
    kind: 'Build',
    format: 'Staging link · desktop + mobile',
    size: '—',
    status: 'awaiting',
    versions: [
      { v: 2, date: '2026-11-11', by: 'lina', note: 'New hero with the property switcher, faster image loading.' },
      { v: 1, date: '2026-11-06', by: 'lina', note: 'First build of the home page.' },
    ],
  },
  {
    id: 'app-research',
    projectId: 'app',
    title: 'Guest research findings',
    kind: 'Document',
    format: 'PDF · 24 pages',
    size: '6.2 MB',
    status: 'approved',
    versions: [{ v: 1, date: '2026-11-06', by: 'nour', note: 'Findings from eight guest interviews and the feature priorities.' }],
  },
  {
    id: 'booking-designs',
    projectId: 'booking',
    title: 'Website designs',
    kind: 'Design',
    format: 'Figma · 38 screens',
    size: '—',
    status: 'approved',
    versions: [
      { v: 3, date: '2026-10-21', by: 'omar', note: 'Final designs including Arabic layouts.' },
      { v: 2, date: '2026-10-14', by: 'omar', note: 'Calmer palette, larger photography.' },
      { v: 1, date: '2026-10-07', by: 'omar', note: 'First design round.' },
    ],
  },
  {
    id: 'identity-guide',
    projectId: 'identity',
    title: 'Brand guidelines',
    kind: 'Document',
    format: 'PDF · 64 pages',
    size: '22 MB',
    status: 'approved',
    versions: [{ v: 1, date: '2026-05-15', by: 'omar', note: 'Guidelines v1.0.' }],
  },
];

export const REQUESTS: ClientRequest[] = [
  {
    id: 'R-1042',
    projectId: 'booking',
    title: 'Add a spa booking section',
    type: 'Extra service',
    detail: 'Guests should be able to book spa treatments from the room page, at least for Halden Marina.',
    priority: 'Normal',
    status: 'awaiting-you',
    created: '2026-11-10',
    owner: 'sara',
    files: ['spa-menu-2026.pdf'],
    log: [
      { date: '2026-11-10', text: 'Request submitted' },
      { date: '2026-11-11', text: 'Sara is looking at scope and timing' },
      { date: '2026-11-12', text: 'Estimate sent: 6 working days, adds one week to launch. Waiting for your go-ahead.' },
    ],
  },
  {
    id: 'R-1039',
    projectId: 'film',
    title: 'Use the sunset drone shot in the opening',
    type: 'Revision',
    detail: 'The sunset drone shot from day two feels more like Halden than the current opening.',
    priority: 'High',
    status: 'in-progress',
    created: '2026-11-13',
    preferred: '2026-11-17',
    owner: 'youssef',
    files: [],
    log: [
      { date: '2026-11-13', text: 'Request submitted' },
      { date: '2026-11-13', text: 'Youssef picked it up, part of the current review round' },
    ],
  },
  {
    id: 'R-1036',
    projectId: 'booking',
    title: 'Show prices with tax included',
    type: 'Revision',
    detail: 'Room prices should include VAT and city tax everywhere, not only at checkout.',
    priority: 'Normal',
    status: 'in-progress',
    created: '2026-11-07',
    owner: 'lina',
    files: [],
    log: [
      { date: '2026-11-07', text: 'Request submitted' },
      { date: '2026-11-08', text: 'Lina picked it up, no change to scope' },
    ],
  },
  {
    id: 'R-1040',
    projectId: 'app',
    title: 'Can the app open the room door?',
    type: 'Support',
    detail: 'Our door locks are from Assa Abloy, model Vostio. Does that work with the app?',
    priority: 'Normal',
    status: 'submitted',
    created: '2026-11-14',
    files: ['lock-spec-sheet.pdf'],
    log: [{ date: '2026-11-14', text: 'Request submitted' }],
  },
  {
    id: 'R-1031',
    projectId: 'film',
    title: 'Add Arabic subtitles',
    type: 'New task',
    detail: 'Subtitles in Arabic on all cuts.',
    priority: 'Normal',
    status: 'done',
    created: '2026-10-28',
    owner: 'youssef',
    files: [],
    log: [
      { date: '2026-10-28', text: 'Request submitted' },
      { date: '2026-10-29', text: 'Added to the plan, no change to budget' },
      { date: '2026-11-05', text: 'Done: subtitles are part of every delivered cut' },
    ],
  },
  {
    id: 'R-1027',
    projectId: 'booking',
    title: 'Swap the hero photo',
    type: 'Revision',
    detail: 'Use the new pool photo from the October shoot.',
    priority: 'Normal',
    status: 'done',
    created: '2026-10-20',
    owner: 'omar',
    files: ['pool-oct-0412.jpg'],
    log: [
      { date: '2026-10-20', text: 'Request submitted' },
      { date: '2026-10-21', text: 'Done in designs v3' },
    ],
  },
];

export const THREADS: Thread[] = [
  {
    id: 't-film',
    projectId: 'film',
    title: 'Brand film',
    messages: [
      { from: 'youssef', at: '2026-11-13T16:20', text: 'Final cut v3 is up for review. The opening is now four seconds and the marina scenes are warmer, as you asked.' },
      { from: 'rania', at: '2026-11-13T18:02', text: 'Much better. One thought: could we open on the sunset drone shot from day two? I sent it as a request.' },
      { from: 'youssef', at: '2026-11-13T18:40', text: 'Good call, I have it. I will cut a version with it so you can compare both side by side tomorrow.' },
    ],
  },
  {
    id: 't-booking',
    projectId: 'booking',
    title: 'Booking website',
    messages: [
      { from: 'lina', at: '2026-11-11T11:05', text: 'Home page v2 is on staging. The property switcher now remembers the last hotel a guest looked at.' },
      { from: 'sara', at: '2026-11-12T09:30', text: 'I sent the estimate for the spa section on your request. It adds about a week, so I wanted your go-ahead before we plan it in.' },
    ],
  },
  {
    id: 't-app',
    projectId: 'app',
    title: 'Guest app',
    messages: [
      { from: 'nour', at: '2026-11-06T14:10', text: 'Research findings are in Deliverables. The biggest pain point by far is waiting at check-in on arrival days.' },
      { from: 'rania', at: '2026-11-06T15:44', text: 'Matches what the front desk tells us. Approved.' },
    ],
  },
  {
    id: 't-support',
    projectId: null,
    title: 'Support',
    messages: [
      { from: 'sara', at: '2026-11-02T10:00', text: 'This thread goes straight to the AURIC support rota. Use it for anything that is not about a single project: access, invoices, urgent issues.' },
    ],
  },
];

export const ACTIVITY: Activity[] = [
  { at: '2026-11-14T09:12', who: 'rania', text: 'asked whether the app can open the room door', projectId: 'app' },
  { at: '2026-11-13T18:40', who: 'youssef', text: 'replied about the sunset drone shot', projectId: 'film' },
  { at: '2026-11-13T16:20', who: 'youssef', text: 'shared Final cut v3 for your review', projectId: 'film' },
  { at: '2026-11-12T09:30', who: 'sara', text: 'sent an estimate for the spa booking section', projectId: 'booking' },
  { at: '2026-11-11T11:05', who: 'lina', text: 'put Home page v2 on staging', projectId: 'booking' },
  { at: '2026-11-08T10:15', who: 'lina', text: 'started on prices with tax included', projectId: 'booking' },
  { at: '2026-11-06T15:44', who: 'rania', text: 'approved the guest research findings', projectId: 'app' },
];

export const NOTICES: Notice[] = [
  { id: 'n1', at: '2026-11-13T16:20', text: 'Brand film, final cut v3 is ready for your review', href: '#/deliverables/film-final', read: false },
  { id: 'n2', at: '2026-11-12T09:30', text: 'Sara needs your go-ahead on the spa booking estimate', href: '#/requests/R-1042', read: false },
  { id: 'n3', at: '2026-11-11T11:05', text: 'Home page v2 is on staging', href: '#/deliverables/booking-home', read: false },
  { id: 'n4', at: '2026-11-06T14:10', text: 'Guest research findings were shared', href: '#/deliverables/app-research', read: true },
];
