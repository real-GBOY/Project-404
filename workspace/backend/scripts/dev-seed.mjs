/*
 * Development seed for AURIC Workspace. Fills a LOCAL server with realistic data by calling the real API as
 * real users, so every rule (approval gate, drafts, attribution, audit) applies exactly as in use.
 *
 *   npm run dev:seed            (the API must be running; defaults to http://localhost:3100/api)
 *
 * It refuses to run against anything that is not localhost, and it is idempotent: a project whose name
 * already exists for a client is left alone. Accounts come from `.env` (the bootstrap administrator) and,
 * for client contacts and staff, from `web/.env.local` (the development test accounts).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const API = process.env.SEED_API_URL ?? "http://localhost:3100/api";
if (!/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\//.test(API + "/")) {
  console.error(`Refusing to seed ${API}: this script only runs against a local server.`);
  process.exit(1);
}

const parseEnv = (file) =>
  fs.existsSync(file)
    ? Object.fromEntries(
        fs.readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l && !l.startsWith("#") && l.includes("=")).map((l) => {
          const i = l.indexOf("=");
          return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, "")];
        }),
      )
    : {};
const env = parseEnv(path.join(here, "..", ".env"));
const webEnv = parseEnv(path.join(here, "..", "..", "web", ".env.local"));
const accounts = webEnv.VITE_DEV_ACCOUNTS ? JSON.parse(webEnv.VITE_DEV_ACCOUNTS) : [];
const account = (email) => accounts.find((a) => a.email === email);

async function call(method, url, token, body) {
  const res = await fetch(API + url, {
    method,
    headers: { ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status} ${text.slice(0, 200)}`);
  return json;
}

async function signIn(email, password, orgName) {
  const first = await call("POST", "/auth/login", null, { email, password });
  const org = first.organizations.find((o) => o.name === orgName);
  if (!org) throw new Error(`${email} is not a member of ${orgName}`);
  return (await call("POST", "/auth/login", null, { email, password, organizationId: org.organizationId })).tokens.accessToken;
}

const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const log = (m) => console.log(m);

const adminEmail = env.AURIC_BOOTSTRAP_ADMIN_EMAIL;
const adminPassword = env.AURIC_BOOTSTRAP_ADMIN_PASSWORD;
if (!adminEmail || !adminPassword) throw new Error("backend/.env needs AURIC_BOOTSTRAP_ADMIN_EMAIL and _PASSWORD");

const adminAuric = await signIn(adminEmail, adminPassword, "AURIC");
const registry = await call("GET", "/workspace/clients", adminAuric);

/** Make sure a client exists; returns its registry row. */
async function ensureClient(name) {
  return registry.find((c) => c.name === name) ?? (await call("POST", "/workspace/clients", adminAuric, { name }));
}

/** Work inside one client: staff token (administrator) plus a client contact token when we have one. */
async function seedClient({ name, contact, project }) {
  const client = await ensureClient(name);
  const staff = await signIn(adminEmail, adminPassword, name);
  const existing = await call("GET", "/workspace/projects", staff);
  if (existing.some((p) => p.name === project.name)) {
    log(`${name}: "${project.name}" already exists, skipped`);
    return client;
  }
  const clientToken = contact && account(contact) ? await signIn(contact, account(contact).password, name) : null;
  const members = await call("GET", "/workspace/members", staff).catch(() => []);
  const person = (email) => members.find((m) => m.email === email);

  const p = await call("POST", "/workspace/projects", staff, {
    name: project.name, kind: project.kind, summary: project.summary, objectives: project.objectives,
    startOn: day(-project.startAgo), dueOn: day(project.dueIn),
  });

  // Team: staff and client contacts who have access to this client.
  for (const [email, role] of project.team ?? []) {
    const m = person(email);
    if (m) await call("POST", `/workspace/projects/${p.id}/team`, staff, { userId: m.userId, memberRole: role }).catch(() => undefined);
  }

  // Phases, milestones, tasks.
  const phaseIds = {};
  for (const ph of project.phases) {
    const made = await call("POST", `/workspace/projects/${p.id}/phases`, staff, { name: ph.name, status: ph.status, startsOn: day(ph.from), endsOn: day(ph.to) });
    phaseIds[ph.name] = made.id;
  }
  for (const m of project.milestones) {
    const made = await call("POST", `/workspace/projects/${p.id}/milestones`, staff, { title: m.title, dueOn: day(m.due), phaseId: phaseIds[m.phase] });
    if (m.done) await call("PATCH", `/workspace/projects/milestones/${made.id}`, staff, { completed: true });
  }
  for (const t of project.tasks) {
    const owner = t.owner ? person(t.owner)?.userId : undefined;
    const made = await call("POST", `/workspace/projects/${p.id}/tasks`, staff, {
      title: t.title, phaseId: phaseIds[t.phase], dueOn: day(t.due), clientVisible: t.internal !== true, ...(owner ? { ownerUserId: owner } : {}),
    });
    if (t.done) await call("PATCH", `/workspace/projects/tasks/${made.id}`, staff, { completed: true });
  }
  if (project.status) await call("PATCH", `/workspace/projects/${p.id}`, staff, { status: project.status });

  // Requests, in every state, going through the real workflow.
  for (const r of project.requests ?? []) {
    const asker = clientToken;
    if (!asker) continue;
    const made = await call("POST", "/workspace/requests", asker, { projectId: p.id, type: r.type, title: r.title, details: r.details, priority: r.priority ?? "normal" });
    const act = (suffix, body) => call("POST", `/workspace/requests/${made.id}/${suffix}`, staff, body);
    const owner = r.owner ? person(r.owner)?.userId : undefined;
    if (r.flow.includes("triage-in")) await act("triage", { scopeImpact: "none" });
    if (r.flow.includes("triage-out")) await act("triage", { scopeImpact: "confirmed", note: r.note });
    if (r.flow.includes("approve")) await act("decision", { decision: "approved", note: r.note });
    if (r.flow.includes("decline")) await act("decision", { decision: "declined", note: r.note });
    if (r.flow.includes("review")) await act("status", { status: "in_review" });
    if (r.flow.includes("awaiting")) await act("status", { status: "awaiting_client", note: r.note });
    if (r.flow.includes("progress")) await act("status", { status: "in_progress" });
    if (r.flow.includes("done")) await act("status", { status: "done" });
    if (owner) await act("assign", { ownerUserId: owner });
  }

  // Deliverables: drafts, awaiting review, approved, and one sent back for changes.
  for (const d of project.deliverables ?? []) {
    const made = await call("POST", "/workspace/deliverables", staff, {
      projectId: p.id, title: d.title, kind: d.kind, firstVersion: { externalUrl: d.url, note: d.note },
    });
    if (d.publish) await call("POST", `/workspace/deliverables/${made.id}/publish`, staff);
    if (d.changes && clientToken) {
      await call("POST", `/workspace/deliverables/${made.id}/decision`, clientToken, { decision: "changes_requested", comment: d.changes });
      await call("POST", `/workspace/deliverables/${made.id}/versions`, staff, { externalUrl: d.url + "-v2", note: d.v2note });
    }
    if (d.approve && clientToken) await call("POST", `/workspace/deliverables/${made.id}/decision`, clientToken, { decision: "approved", comment: "" });
  }

  // Updates: published and a draft.
  for (const u of project.updates ?? []) {
    const made = await call("POST", "/workspace/updates", staff, { projectId: p.id, title: u.title, body: u.body });
    if (u.publish) await call("POST", `/workspace/updates/${made.id}/publish`, staff);
  }

  // A short conversation between the client and the team.
  if (clientToken && project.chat?.length) {
    const c = await call("POST", `/workspace/projects/${p.id}/conversation`, clientToken).catch(() => null);
    const s = await call("POST", `/workspace/projects/${p.id}/conversation`, staff).catch(() => null);
    if (c && s) {
      let n = 0;
      for (const [who, body] of project.chat) {
        await call("POST", `/conversations/${c.conversationId}/messages`, who === "client" ? clientToken : staff, { body, clientMessageId: `seed-${p.id}-${n++}` });
      }
    }
  }

  log(`${name}: seeded "${project.name}"`);
  return client;
}

/** Private notes live in AURIC's own organization. */
async function note(client, body, pinned = false) {
  const notes = await call("GET", `/workspace/internal-notes?clientOrganizationId=${client.clientOrganizationId}`, adminAuric);
  if (notes.some((n) => n.body === body)) return;
  await call("POST", "/workspace/internal-notes", adminAuric, { clientOrganizationId: client.clientOrganizationId, subjectType: "client", subjectId: client.clientOrganizationId, body, pinned });
}

const PRIYA = "pm@auric.local";
const TARIQ = "dev@auric.local";

const demo = await seedClient({
  name: "Demo Client",
  contact: "client@demo-client.test",
  project: {
    name: "Booking website", kind: "website", startAgo: 60, dueIn: 35, status: "on-track",
    summary: "A fast direct-booking website for three properties, connected to the property system so rooms and rates are always live.",
    objectives: ["Move 30% of bookings from agencies to direct", "Any room page loads in under 1.5 seconds on a phone", "One booking flow, in English and Arabic"],
    team: [[PRIYA, "Account lead"], [TARIQ, "Front-end engineer"], ["client@demo-client.test", "Client sponsor"], ["member@demo-client.test", "Marketing"]],
    phases: [
      { name: "Discover", status: "done", from: -60, to: -42 },
      { name: "Design", status: "done", from: -41, to: -18 },
      { name: "Build", status: "active", from: -17, to: 14 },
      { name: "Launch", status: "next", from: 15, to: 35 },
    ],
    milestones: [
      { title: "Design signed off", due: -18, phase: "Design", done: true },
      { title: "Home page on staging", due: -7, phase: "Build", done: true },
      { title: "Room pages on staging", due: 6, phase: "Build" },
      { title: "Booking end to end", due: 14, phase: "Build" },
      { title: "Launch", due: 35, phase: "Launch" },
    ],
    tasks: [
      { title: "Sitemap and content plan", phase: "Discover", due: -50, owner: PRIYA, done: true },
      { title: "Booking flow wireframes", phase: "Discover", due: -43, owner: PRIYA, done: true },
      { title: "Home and room page designs", phase: "Design", due: -25, owner: PRIYA, done: true },
      { title: "Arabic layouts (right to left)", phase: "Design", due: -19, owner: PRIYA, done: true },
      { title: "Home page build", phase: "Build", due: -7, owner: TARIQ, done: true },
      { title: "Room pages with live availability", phase: "Build", due: 6, owner: TARIQ },
      { title: "Rates and inventory sync", phase: "Build", due: 10, owner: TARIQ },
      { title: "Payment and confirmation emails", phase: "Build", due: 14, owner: TARIQ },
      { title: "Speed and accessibility pass", phase: "Launch", due: 25, owner: TARIQ },
      { title: "Chase the payment provider for sandbox keys", phase: "Build", due: 3, owner: PRIYA, internal: true },
      { title: "Internal review of the Arabic copy", phase: "Build", due: 8, owner: PRIYA, internal: true },
    ],
    requests: [
      { type: "revision", title: "Swap the hero photo on the home page", details: "The marina photo feels dark. Could we try the terrace at sunrise?", flow: ["triage-in", "progress"], owner: TARIQ },
      { type: "new_task", title: "Add a gift voucher page", details: "We sell vouchers at the front desk and would like them online too.", flow: ["triage-out", "approve", "progress"], note: "Quoted separately, agreed by phone.", owner: TARIQ, priority: "high" },
      { type: "extra_service", title: "A loyalty programme sign-up flow", details: "Members should be able to join while booking.", flow: ["triage-out"], note: "Outside the original brief; needs a quote." },
      { type: "support", title: "Which fonts can we use in newsletters?", details: "Our email agency is asking.", flow: ["triage-in", "awaiting"], note: "Do you have the licence for the display font?", owner: PRIYA },
      { type: "revision", title: "Footer links to the old privacy page", details: "Please point them at the new policy.", flow: ["triage-in", "progress", "done"], owner: TARIQ },
      { type: "extra_service", title: "Translate the site into French", details: "For the spring campaign.", flow: ["triage-out", "decline"], note: "Out of capacity this quarter; we suggest phase two." },
    ],
    deliverables: [
      { title: "Home page design", kind: "design", url: "https://example.com/seed/home-design", note: "First design round.", publish: true, changes: "The booking bar is too small on phones.", v2note: "Bigger booking bar, tested on three phones.", approve: true },
      { title: "Room page on staging", kind: "build", url: "https://example.com/seed/room-page", note: "Live availability connected to the test data.", publish: true },
      { title: "Brand guidelines summary", kind: "document", url: "https://example.com/seed/brand-guidelines", note: "Draft for internal review.", publish: false },
    ],
    updates: [
      { title: "Home page is on staging", body: "The new home page is live on the staging site with the property switcher. Room pages are next.", publish: true },
      { title: "Design signed off", body: "Thank you for signing off the designs. Build is under way and on schedule.", publish: true },
      { title: "Next week: room pages", body: "Draft: we will share the first room page with live availability.", publish: false },
    ],
    chat: [["client", "Hi team, how is the room page coming along?"], ["staff", "Good progress. A first version will be on staging within a week, and we will share it for review."], ["client", "Great, thank you. Maya from marketing will join the review."]],
  },
});

await seedClient({
  name: "Demo Client",
  contact: "client@demo-client.test",
  project: {
    name: "Autumn brand refresh", kind: "design", startAgo: 120, dueIn: -20, status: "complete",
    summary: "A refreshed logo lockup and colour palette for the autumn campaign. Delivered.",
    objectives: ["New lockup for print and screen", "A calmer palette"],
    team: [[PRIYA, "Account lead"]],
    phases: [{ name: "Explore", status: "done", from: -120, to: -90 }, { name: "Refine", status: "done", from: -89, to: -40 }, { name: "Hand over", status: "done", from: -39, to: -20 }],
    milestones: [{ title: "Direction approved", due: -90, phase: "Explore", done: true }, { title: "Final files delivered", due: -20, phase: "Hand over", done: true }],
    tasks: [{ title: "Logo explorations", phase: "Explore", due: -100, owner: PRIYA, done: true }, { title: "Palette and type", phase: "Refine", due: -60, owner: PRIYA, done: true }, { title: "Export final files", phase: "Hand over", due: -22, owner: PRIYA, done: true }],
    deliverables: [{ title: "Final logo pack", kind: "design", url: "https://example.com/seed/logo-pack", note: "All formats.", publish: true, approve: true }],
    updates: [{ title: "Project complete", body: "All final files are delivered. Thank you for a lovely project.", publish: true }],
  },
});

const second = await seedClient({
  name: "Second Co",
  contact: "second.admin@second-co.test",
  project: {
    name: "Mobile app", kind: "app", startAgo: 30, dueIn: 90, status: "on-track",
    summary: "A companion app for Second Co's customers.",
    objectives: ["Ship on iOS and Android", "Offline order history"],
    phases: [{ name: "Discover", status: "done", from: -30, to: -16 }, { name: "Build", status: "active", from: -15, to: 60 }, { name: "Launch", status: "next", from: 61, to: 90 }],
    milestones: [{ title: "Prototype tested with customers", due: -10, phase: "Discover", done: true }, { title: "Beta to staff", due: 40, phase: "Build" }],
    tasks: [{ title: "User interviews", phase: "Discover", due: -20, done: true }, { title: "Login and onboarding", phase: "Build", due: 10 }, { title: "Order history", phase: "Build", due: 25 }],
    requests: [{ type: "support", title: "Can we see the prototype on Android?", details: "Our team uses Android phones.", flow: ["triage-in"] }],
    deliverables: [{ title: "Clickable prototype", kind: "design", url: "https://example.com/seed/prototype", note: "Figma prototype.", publish: true }],
    updates: [{ title: "Interviews complete", body: "We spoke to twelve customers; findings are in the prototype.", publish: true }],
  },
});

const third = await seedClient({
  name: "Third Co",
  project: {
    name: "Launch campaign", kind: "strategy", startAgo: 10, dueIn: 50, status: "in-review",
    summary: "Positioning and a 60-day launch plan.",
    objectives: ["A clear positioning statement", "A channel plan with budgets"],
    phases: [{ name: "Research", status: "active", from: -10, to: 10 }, { name: "Plan", status: "next", from: 11, to: 50 }],
    milestones: [{ title: "Research readout", due: 10, phase: "Research" }],
    tasks: [{ title: "Competitor review", phase: "Research", due: 4 }, { title: "Customer survey", phase: "Research", due: 8 }],
  },
});

await note(await ensureClient("Demo Client"), "Prefers WhatsApp for quick questions. Marketing sign-off needs Dana.", true);
await note(await ensureClient("Demo Client"), "Invoices are paid on 30-day terms; remind a week before.");
await note(second, "Small team, decisions are quick. Sam is the only approver.");
await note(third, "Early stage. Budget not confirmed yet.");

// ── The Client Sun: contract date, core services, and twelve rays per project ─────────────
/**
 * Give an existing project its sun. Idempotent: a project that already has any ray planned is left alone.
 * rays: [ray, title, service, { due, done?, deliverable? }]. A ray tied to a deliverable lights when that
 * deliverable is approved; otherwise it lights when its milestone is completed (done: true).
 */
async function applySun(clientName, projectName, { contract, services, rays }) {
  const staff = await signIn(adminEmail, adminPassword, clientName);
  const project = (await call("GET", "/workspace/projects", staff)).find((p) => p.name === projectName);
  if (!project) return log(`${clientName}: no "${projectName}" for a sun`);
  const detail = await call("GET", `/workspace/projects/${project.id}`, staff);
  if (detail.milestones.some((m) => m.ray != null)) return log(`${clientName}: "${projectName}" already has a sun, skipped`);

  await call("PATCH", `/workspace/projects/${project.id}`, staff, { contractSignedOn: contract == null ? null : day(contract), coreServices: services });
  const deliverables = await call("GET", `/workspace/deliverables?projectId=${project.id}`, staff);
  const byTitle = new Map(detail.milestones.map((m) => [m.title.toLowerCase(), m]));
  const toComplete = [];
  for (const [ray, title, service, opts] of rays) {
    let m = byTitle.get(title.toLowerCase());
    if (!m) m = await call("POST", `/workspace/projects/${project.id}/milestones`, staff, { title, dueOn: day(opts.due) });
    const deliverable = opts.deliverable ? deliverables.find((d) => d.title === opts.deliverable) : null;
    await call("PATCH", `/workspace/projects/milestones/${m.id}`, staff, { ray, service, deliverableId: deliverable?.id ?? null });
    if (opts.done && !deliverable && !m.completedAt) toComplete.push(m.id);
  }
  // Completing after planning, so each newly lit ray (and a completed sun) is announced in the activity feed.
  for (const id of toComplete) await call("PATCH", `/workspace/projects/milestones/${id}`, staff, { completed: true });
  log(`${clientName}: "${projectName}" sun planned (${rays.length} rays)`);
}

await applySun("Demo Client", "Booking website", {
  contract: -62,
  services: ["software", "design"],
  rays: [
    [1, "Discovery workshop", "strategy", { due: -55, done: true }],
    [2, "Sitemap and content plan approved", "content", { due: -48, done: true }],
    [3, "Booking flow wireframes approved", "design", { due: -43, done: true }],
    [4, "Design signed off", "design", { due: -18, deliverable: "Home page design" }],
    [5, "Home page on staging", "software", { due: -7, done: true }],
    [6, "Room pages on staging", "software", { due: 6, deliverable: "Room page on staging" }],
    [7, "Booking end to end", "software", { due: 14 }],
    [8, "Launch", "software", { due: 35 }],
    [9, "Launch press release", "pr", { due: 36 }],
    [10, "First-month growth report", "strategy", { due: 65 }],
    [11, "AI concierge pilot", "ai", { due: 80 }],
    [12, "Case study published", "media", { due: 95 }],
  ],
});

await applySun("Demo Client", "Autumn brand refresh", {
  contract: -125,
  services: ["design"],
  rays: [
    [1, "Brand audit", "strategy", { due: -118, done: true }],
    [2, "Moodboards", "design", { due: -112, done: true }],
    [3, "Direction approved", "design", { due: -90, done: true }],
    [4, "Logo explorations", "design", { due: -80, done: true }],
    [5, "Palette and type", "design", { due: -60, done: true }],
    [6, "Lockup refined", "design", { due: -50, done: true }],
    [7, "Print proofs", "design", { due: -40, done: true }],
    [8, "Screen guidelines", "content", { due: -32, done: true }],
    [9, "Launch announcement", "pr", { due: -28, done: true }],
    [10, "Team handover", "strategy", { due: -24, done: true }],
    [11, "Templates delivered", "design", { due: -22, done: true }],
    [12, "Final files delivered", "design", { due: -20, deliverable: "Final logo pack" }],
  ],
});

await applySun("Demo Client", "Brand film", {
  contract: -16,
  services: ["media", "pr"],
  rays: [
    [1, "Treatment approved", "media", { due: -12, done: true }],
    [2, "Shoot wrapped", "media", { due: -6, done: true }],
    [3, "First cut", "media", { due: -3, deliverable: "Film, first cut" }],
    [4, "Second cut", "media", { due: -1, deliverable: "Film, second cut" }],
    [5, "Final cut", "media", { due: 0, deliverable: "Film, final cut" }],
    [6, "Social cut-downs", "media", { due: 10 }],
    [7, "Press screening", "pr", { due: 20 }],
  ],
});

await applySun("Second Co", "Mobile app", {
  contract: -31,
  services: ["software", "ai"],
  rays: [
    [1, "User interviews", "strategy", { due: -20, done: true }],
    [2, "Prototype tested with customers", "design", { due: -10, done: true }],
    [3, "Clickable prototype approved", "design", { due: -2, deliverable: "Clickable prototype" }],
    [4, "Beta to staff", "software", { due: 40 }],
    [5, "Smart reorder (AI)", "ai", { due: 55 }],
  ],
});

await applySun("Third Co", "Launch campaign", {
  contract: null,
  services: ["strategy", "pr"],
  rays: [
    [1, "Research readout", "strategy", { due: 10 }],
    [2, "Positioning approved", "strategy", { due: 20 }],
  ],
});

log("\nDone. Sign in with the test accounts card at http://localhost:5180/");
