/*
 * Development seed for AURIC Workspace. Fills a LOCAL server with realistic data by calling the real API, the way
 * people would use it: the admin creates companies and invites people, each invitation is accepted through the
 * public activation endpoint, then projects get their team, milestones and updates.
 *
 *   npm run dev:seed            (the API must be running; defaults to http://localhost:3100/api)
 *
 * It refuses to run against anything that is not localhost, and it is idempotent: existing companies, people
 * and projects (matched by name or email) are left alone. The admin comes from `backend/.env`; everyone else,
 * with their passwords, from `web/.env.local` (the development test accounts, git-ignored).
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
          return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, "")];
        }),
      )
    : {};
const env = parseEnv(path.join(here, "..", ".env"));
const webEnv = parseEnv(path.join(here, "..", "..", "web", ".env.local"));
const accounts = webEnv.VITE_DEV_ACCOUNTS ? JSON.parse(webEnv.VITE_DEV_ACCOUNTS) : [];
const password = (email) => accounts.find((a) => a.email === email)?.password;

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

async function signIn(email, pw) {
  const first = await call("POST", "/auth/login", null, { email, password: pw });
  if (first.tokens?.accessToken && first.organizationId) return first.tokens.accessToken;
  const org = first.organizations.find((o) => o.name === "AURIC") ?? first.organizations[0];
  return (await call("POST", "/auth/login", null, { email, password: pw, organizationId: org.organizationId })).tokens.accessToken;
}

const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const log = (m) => console.log(m);

const adminEmail = env.AURIC_BOOTSTRAP_ADMIN_EMAIL;
const adminPassword = env.AURIC_BOOTSTRAP_ADMIN_PASSWORD;
if (!adminEmail || !adminPassword) throw new Error("backend/.env needs AURIC_BOOTSTRAP_ADMIN_EMAIL and _PASSWORD");
const admin = await signIn(adminEmail, adminPassword);

/** Accept an invitation with the test password, so the account can sign in. */
async function activate(invite, email) {
  const pw = password(email);
  if (!pw) return log(`  ${email}: no test password in web/.env.local, left pending`);
  await call("POST", `/workspace/invitations/${invite.token}/accept`, null, { password: pw });
}

// ── Team ────────────────────────────────────────────────────────────────────
const TEAM = [
  { name: "Priya Manager", email: "pm@auric.local", role: "team_member" },
  { name: "Tariq Developer", email: "dev@auric.local", role: "team_member" },
  { name: "Lina Designer", email: "lina@auric.local", role: "team_member" }, // stays pending: shows an open invitation
];
let team = await call("GET", "/workspace/team", admin);
for (const t of TEAM) {
  if (team.some((p) => p.email === t.email)) continue;
  const r = await call("POST", "/workspace/team", admin, t);
  if (t.email !== "lina@auric.local") await activate(r.invite, t.email);
  log(`Team: ${t.name} invited${password(t.email) && t.email !== "lina@auric.local" ? " and activated" : ""}`);
}
team = await call("GET", "/workspace/team", admin);
const staff = (email) => team.find((p) => p.email === email)?.userId;

// ── Companies and their people ─────────────────────────────────────────────
const COMPANIES = [
  {
    name: "Demo Client", website: "demo-client.test", contactEmail: "hello@demo-client.test", phone: "+971 4 000 0000",
    notes: "Prefers WhatsApp for quick questions. Marketing sign-off needs Dana.",
    people: [{ name: "Dana Haddad", email: "client@demo-client.test" }, { name: "Maya Saleh", email: "member@demo-client.test" }],
  },
  {
    name: "Second Co", website: "second-co.test", contactEmail: "team@second-co.test",
    notes: "Small team, decisions are quick. Sam is the only approver.",
    people: [{ name: "Sam Second", email: "second.admin@second-co.test" }],
  },
  { name: "Third Co", website: "third-co.test", notes: "Early stage. Budget not confirmed yet.", people: [{ name: "Omar Third", email: "omar@third-co.test" }] },
];
let companies = await call("GET", "/workspace/companies", admin);
for (const c of COMPANIES) {
  let row = companies.find((x) => x.name === c.name);
  if (!row) {
    const { people: _p, ...info } = c;
    row = await call("POST", "/workspace/companies", admin, info);
    log(`Company: ${c.name}`);
  }
  const detail = await call("GET", `/workspace/companies/${row.id}`, admin);
  for (const person of c.people) {
    if (detail.users.some((u) => u.email === person.email)) continue;
    const r = await call("POST", `/workspace/companies/${row.id}/users`, admin, person);
    await activate(r.invite, person.email);
    log(`  ${c.name}: ${person.name} invited${password(person.email) ? " and activated" : " (pending)"}`);
  }
}
companies = await call("GET", "/workspace/companies", admin);
const companyId = (name) => companies.find((c) => c.name === name).id;

// ── Projects ───────────────────────────────────────────────────────────────
const PRIYA = "pm@auric.local";
const TARIQ = "dev@auric.local";

const PROJECTS = [
  {
    company: "Demo Client", name: "Booking website", kind: "website", status: "in_progress", progressPct: 55, start: -60, due: 35,
    description: "A fast direct-booking website for three properties, connected to the property system so rooms and rates are always live.",
    overview: "Goals\n• Move 30% of bookings from agencies to direct\n• Any room page loads in under 1.5 seconds on a phone\n• One booking flow, in English and Arabic\n\nIncluded: design, build, integration with the property system, launch support.",
    team: [[PRIYA, "Project lead"], [TARIQ, "Front-end engineer"]],
    milestones: [["Design signed off", -18, true], ["Home page on staging", -7, true], ["Room pages on staging", 6], ["Booking end to end", 14], ["Launch", 35]],
    updates: [
      ["Design signed off", "Thank you for signing off the designs. Build is under way and on schedule.", true, null],
      ["Home page is on staging", "The new home page is live on the staging site with the property switcher. Room pages are next.", true, null],
      ["Payment provider sandbox", "Still waiting on sandbox keys from the provider. Chasing again Monday.", false, PRIYA],
    ],
  },
  {
    company: "Demo Client", name: "Autumn brand refresh", kind: "design", status: "completed", start: -120, due: -20,
    description: "A refreshed logo lockup and colour palette for the autumn campaign.",
    overview: "A new lockup for print and screen, and a calmer palette. Delivered with full guidelines.",
    team: [[PRIYA, "Design lead"]],
    milestones: [["Direction approved", -90, true], ["Final files delivered", -20, true]],
    updates: [["Project complete", "All final files are delivered. Thank you for a lovely project.", true, null]],
  },
  {
    company: "Demo Client", name: "Brand film", kind: "video", status: "planning", progressPct: 5, start: 7, due: 60,
    description: "A 90-second brand film for the new season, with social cut-downs.",
    overview: "Treatment, one shoot day across two properties, edit, and three social cut-downs.",
    team: [],
    milestones: [["Treatment approved", 10], ["Shoot day", 24], ["Final cut", 50]],
    updates: [],
  },
  {
    company: "Second Co", name: "Mobile app", kind: "app", status: "in_progress", progressPct: 30, start: -30, due: 90,
    description: "A companion app for Second Co's customers, on iOS and Android.",
    overview: "Goals\n• Ship on iOS and Android\n• Offline order history\n• Reorder in two taps",
    team: [[PRIYA, "Project lead"]],
    milestones: [["Prototype tested with customers", -10, true], ["Beta to staff", 40], ["Store launch", 90]],
    updates: [["Interviews complete", "We spoke to twelve customers; the findings are in the prototype.", true, null]],
  },
  {
    company: "Third Co", name: "Launch campaign", kind: "strategy", status: "on_hold", progressPct: 15, start: -10, due: 50,
    description: "Positioning and a 60-day launch plan.",
    overview: "A clear positioning statement and a channel plan with budgets.",
    team: [],
    milestones: [["Research readout", 10], ["Positioning approved", 20]],
    updates: [["Paused for budget", "On hold until the budget is confirmed.", false, null]],
  },
];

const existing = await call("GET", "/workspace/projects", admin);
for (const p of PROJECTS) {
  if (existing.some((x) => x.name === p.name && x.companyName === p.company)) {
    log(`${p.company}: "${p.name}" already exists, skipped`);
    continue;
  }
  const made = await call("POST", "/workspace/projects", admin, {
    companyId: companyId(p.company), name: p.name, kind: p.kind, description: p.description, overview: p.overview,
    status: p.status, ...(p.progressPct != null ? { progressPct: p.progressPct } : {}), startOn: day(p.start), dueOn: day(p.due),
  });
  for (const [email, responsibility] of p.team) {
    const id = staff(email);
    if (id) await call("POST", `/workspace/projects/${made.id}/team`, admin, { userId: id, responsibility });
  }
  for (const [title, due, done] of p.milestones) {
    const m = await call("POST", `/workspace/projects/${made.id}/milestones`, admin, { title, dueOn: day(due) });
    if (done) await call("PATCH", `/workspace/projects/milestones/${m.id}`, admin, { done: true });
  }
  for (const [title, body, visibleToClient, author] of p.updates) {
    // An internal note from a team member goes through their own account (they may post on assigned projects).
    const token = author && password(author) ? await signIn(author, password(author)) : admin;
    await call("POST", `/workspace/projects/${made.id}/updates`, token, { title, body, visibleToClient });
  }
  log(`${p.company}: seeded "${p.name}"`);
}

log("\nDone. Sign in with the test accounts card at http://localhost:5180/");
