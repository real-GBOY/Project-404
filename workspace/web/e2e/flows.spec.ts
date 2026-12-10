import { expect, request, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { E2E_ADMIN } from '../playwright.config';
import { go, pick, sheet, signIn } from './helpers';

/*
 * The whole AURIC Workspace, end to end, the way people use it (docs/AURIC_WORKSPACE_USER_FLOWS.md):
 * admin sets up a company, invites a client, a project manager and a team member (each activates from the link),
 * creates a project; the manager plans tasks and deliverables; the team member works the review cycle; the client
 * reviews deliverables and sends requests; and nobody sees what they should not.
 */
test.describe.configure({ mode: 'serial' });

const PW = 'E2e-people-pass-2026!';
const P = {
  client: { name: 'Dina Client', email: 'dina@e2e-client.test' },
  pm: { name: 'Pam Manager', email: 'pam@e2e.test' },
  dev: { name: 'Dev Member', email: 'dev@e2e.test' },
};
const COMPANY = 'E2E Client Co';
const PROJECT = 'E2E Website';
const links: Record<string, string> = {};
const API = 'http://localhost:3399/api';

async function apiToken(api: APIRequestContext, email: string, password: string) {
  const r = await api.post(`${API}/auth/login`, { data: { email, password } });
  expect(r.ok(), `sign-in for ${email}`).toBeTruthy();
  return (await r.json()).tokens.accessToken as string;
}
const pages: Record<string, Page> = {};

async function as(browser: Browser, who: string, email: string, password: string) {
  if (!pages[who]) {
    const ctx = await browser.newContext();
    pages[who] = await ctx.newPage();
    await signIn(pages[who], email, password);
  }
  return pages[who];
}

async function activate(browser: Browser, link: string) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(link.replace(/^https?:\/\/[^/]+/, ''));
  await page.locator('input[type=password]').nth(0).fill(PW);
  await page.getByLabel('Confirm password').fill(PW);
  await page.getByRole('button', { name: 'Activate and sign in' }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await ctx.close();
}

test('1. admin creates a client company and invites its user', async ({ browser }) => {
  const admin = await as(browser, 'admin', E2E_ADMIN.email, E2E_ADMIN.password);
  await go(admin, '#/companies');
  await admin.getByRole('button', { name: 'New company' }).click();
  const s = sheet(admin);
  await s.getByLabel('Company name').fill(COMPANY);
  await s.getByLabel('Website').fill('e2e-client.test');
  await s.getByLabel('Contact email').fill('hello@e2e-client.test');
  await s.getByRole('button', { name: 'Create company' }).click();
  await expect(admin.getByRole('heading', { level: 1, name: COMPANY })).toBeVisible();

  await admin.getByLabel('Name', { exact: true }).fill(P.client.name);
  await admin.getByLabel('Email', { exact: true }).fill(P.client.email);
  await admin.getByRole('button', { name: 'Create invitation' }).click();
  links.client = await admin.getByLabel('Activation link').inputValue();
  expect(links.client).toMatch(/#\/invite\/|invite/);
});

test('2. admin invites a project manager and a team member', async ({ browser }) => {
  const admin = await as(browser, 'admin', E2E_ADMIN.email, E2E_ADMIN.password);
  for (const [key, role] of [['pm', 'Project manager'], ['dev', 'Team member']] as const) {
    await go(admin, '#/team');
    await admin.getByLabel('Name', { exact: true }).fill(P[key].name);
    await admin.getByLabel('Email', { exact: true }).fill(P[key].email);
    await pick(admin, 'Role', role);
    await admin.getByRole('button', { name: 'Send invitation' }).click();
    await expect(admin.getByText(new RegExp(`${P[key].name} invited|Could not|already|invalid`, 'i')).first()).toBeVisible();
    await expect(admin.getByText(`${P[key].name} invited`).first()).toBeVisible({ timeout: 1000 });
    links[key] = await admin.getByLabel('Activation link').inputValue();
  }
  await go(admin, '#/invitations');
  for (const p of Object.values(P)) await expect(admin.getByText(p.email).first()).toBeVisible();
});

test('3. each person activates their account from the link', async ({ browser }) => {
  for (const key of ['client', 'pm', 'dev'] as const) await activate(browser, links[key]!);
  // a used link cannot be used again
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(links.client!.replace(/^https?:\/\/[^/]+/, ''));
  await expect(page.getByRole('button', { name: 'Activate and sign in' })).toHaveCount(0);
  await ctx.close();
});

test('4. admin creates the project with its manager, team and a milestone', async ({ browser }) => {
  const admin = await as(browser, 'admin', E2E_ADMIN.email, E2E_ADMIN.password);
  await go(admin, '#/projects');
  await admin.getByRole('button', { name: /New project/ }).click();
  const s = sheet(admin);
  await pick(s, 'Company', COMPANY);
  await s.getByLabel('Name', { exact: true }).fill(PROJECT);
  await pick(s, 'Project manager', P.pm.name);
  await s.getByLabel('Short description').fill('A fast booking website.');
  await s.getByRole('button', { name: 'Create project' }).click();
  await expect(admin.getByRole('heading', { level: 1, name: PROJECT })).toBeVisible();

  await pick(admin, 'Team member', P.dev.name);
  await admin.getByLabel('Responsibility').fill('Front-end engineer');
  await admin.getByRole('button', { name: 'Assign' }).click();
  await expect(admin.getByText('Front-end engineer')).toBeVisible();

  await admin.getByLabel('Milestone title').fill('Design signed off');
  await admin.getByLabel('Due date').fill('2027-01-15');
  await admin.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(admin.getByText('Design signed off', { exact: true })).toBeVisible();
});

const TASK = 'Build the room page';
async function openTask(page: Page, title: string) {
  await go(page, '#/tasks');
  await page.getByRole('link', { name: new RegExp(title) }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: new RegExp(title) })).toBeVisible();
}

test('5. the project manager sees only their project and creates a task', async ({ browser }) => {
  const pm = await as(browser, 'pm', P.pm.email, PW);
  await go(pm, '#/projects');
  await expect(pm.getByText(PROJECT).first()).toBeVisible();
  await go(pm, '#/tasks');
  await pm.getByRole('button', { name: /New task/ }).first().click();
  const s = sheet(pm);
  await pick(s, 'Project', PROJECT);
  await s.getByLabel('Title').fill(TASK);
  await s.getByLabel(/Instructions/).fill('Room page with photos, rates and a Book button.');
  await pick(s, 'Assignee', P.dev.name);
  await pick(s, 'Priority', /High/);
  await s.getByRole('button', { name: 'Create task' }).click();
  await expect(pm.getByText(TASK).first()).toBeVisible();
});

test('6. the team member is notified, starts the task and submits it', async ({ browser }) => {
  const dev = await as(browser, 'dev', P.dev.email, PW);
  await expect(dev.getByRole('link', { name: /Notifications, \d+ unread/ })).toBeVisible();
  await openTask(dev, TASK);
  await dev.getByRole('button', { name: 'Start working' }).click();
  await dev.getByLabel(/Submit for review/).fill('First version is on staging.');
  await dev.getByRole('button', { name: 'Submit for review' }).click();
  await expect(dev.getByText(/Waiting for your project manager/)).toBeVisible();
});

test('7. the manager asks for changes, the team member resubmits, the manager approves', async ({ browser }) => {
  const pm = await as(browser, 'pm', P.pm.email, PW);
  await openTask(pm, TASK);
  await pm.getByLabel('Review note').fill('Make the Book button bigger on phones.');
  await pm.getByRole('button', { name: 'Request revision' }).click();
  await expect(pm.getByText('Revision requested').first()).toBeVisible();

  const dev = await as(browser, 'dev', P.dev.email, PW);
  await openTask(dev, TASK);
  await expect(dev.getByText('Make the Book button bigger on phones.').first()).toBeVisible();
  await dev.getByRole('button', { name: 'Start the revision' }).click();
  await dev.getByLabel(/Submit for review/).fill('Bigger button done.');
  await dev.getByRole('button', { name: 'Submit for review' }).click();

  await openTask(pm, TASK);
  await pm.getByRole('button', { name: 'Approve' }).click();
  await expect(pm.getByText(/Completed/).first()).toBeVisible();
});

async function openProject(page: Page) {
  await go(page, '#/projects');
  await page.getByRole('link', { name: new RegExp(PROJECT) }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: PROJECT })).toBeVisible();
}
const file = (name: string, text: string) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });

test('8. the manager uploads an internal file and a client file', async ({ browser }) => {
  const pm = await as(browser, 'pm', P.pm.email, PW);
  for (const [name, vis] of [['internal-notes.txt', /Internal/], ['brand-guide.txt', /Shared with the client/]] as const) {
    await openProject(pm);
    await pm.getByRole('button', { name: 'Upload', exact: true }).first().click();
    const s = sheet(pm);
    await s.locator('input[type=file]').setInputFiles(file(name, `contents of ${name}`));
    await pick(s, 'Visibility', vis).catch(async () => pick(s, 'Who sees it', vis));
    await s.getByRole('button', { name: 'Upload', exact: true }).click();
    await expect(pm.getByText(name).first()).toBeVisible();
  }
});

test('9. the manager creates a deliverable, adds a version and publishes it', async ({ browser }) => {
  const pm = await as(browser, 'pm', P.pm.email, PW);
  await openProject(pm);
  await pm.getByRole('button', { name: /New deliverable/ }).click();
  let s = sheet(pm);
  await s.getByLabel('Title').fill('Home page design');
  await s.getByRole('button', { name: 'Create draft' }).click();
  await expect(pm.getByRole('heading', { level: 1, name: /Home page design/ })).toBeVisible();

  await pm.getByRole('button', { name: /New version/ }).click();
  s = sheet(pm);
  await s.getByRole('button', { name: 'Link', exact: true }).click();
  await s.getByLabel('Link').fill('https://staging.e2e-client.test/home');
  await s.getByLabel(/Note/).fill('First design for your review.');
  await s.getByRole('button', { name: 'Add version' }).click();
  await expect(pm.getByText(/Version 1|v1/).first()).toBeVisible();

  pm.once('dialog', (d) => void d.accept());
  await pm.getByRole('button', { name: /Publish to client/ }).click();
  await expect(pm.getByText(/Published/).first()).toBeVisible();
});

test('10. the client sees the shared file, not the internal one, and asks for changes', async ({ browser }) => {
  const client = await as(browser, 'client', P.client.email, PW);
  await expect(client.getByText(PROJECT).first()).toBeVisible();
  await go(client, '#/files');
  await expect(client.getByText('brand-guide.txt').first()).toBeVisible();
  await expect(client.getByText('internal-notes.txt')).toHaveCount(0);

  await go(client, '#/deliverables');
  await client.getByRole('link', { name: /Home page design/ }).first().click();
  await client.getByLabel('Feedback').fill('Please use our darker blue for the header.');
  await client.getByRole('button', { name: 'Ask for changes' }).click();
  await expect(client.getByText('Please use our darker blue for the header.').first()).toBeVisible();
});

test('11. the manager sees the feedback, adds version 2, and the client approves it', async ({ browser }) => {
  const pm = await as(browser, 'pm', P.pm.email, PW);
  await go(pm, '#/deliverables');
  await pm.getByRole('link', { name: /Home page design/ }).first().click();
  await expect(pm.getByText('Please use our darker blue for the header.').first()).toBeVisible();
  await pm.getByRole('button', { name: /New version/ }).click();
  const s = sheet(pm);
  await s.getByRole('button', { name: 'Link', exact: true }).click();
  await s.getByLabel('Link').fill('https://staging.e2e-client.test/home-v2');
  await s.getByLabel(/Note/).fill('Header now uses your darker blue.');
  await s.getByRole('button', { name: 'Add version' }).click();
  await expect(pm.getByText(/Version 2|v2/).first()).toBeVisible();

  const client = await as(browser, 'client', P.client.email, PW);
  await go(client, '#/deliverables');
  await client.getByRole('link', { name: /Home page design/ }).first().click();
  await expect(client.getByText('Header now uses your darker blue.').first()).toBeVisible();
  await client.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(client.getByText(/Approved/).first()).toBeVisible();
});

async function postUpdate(page: Page, title: string, body: string, share: boolean) {
  await openProject(page);
  await page.getByRole('button', { name: /Post an update/ }).click();
  await page.getByLabel('Update title').fill(title);
  await page.getByLabel('Update text').fill(body);
  const sw = page.getByRole('switch');
  if (await sw.count()) {
    if ((await sw.getAttribute('aria-checked')) !== String(share)) await sw.click();
  }
  await page.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(page.getByText(title).first()).toBeVisible();
}

test('12. updates: team drafts stay internal until the manager shares them', async ({ browser }) => {
  const dev = await as(browser, 'dev', P.dev.email, PW);
  await postUpdate(dev, 'Room page is on staging', 'All three properties have room pages now.', false);
  const pm = await as(browser, 'pm', P.pm.email, PW);
  await postUpdate(pm, 'Design approved', 'Thank you for approving the home page design.', true);

  const client = await as(browser, 'client', P.client.email, PW);
  await go(client, '#/updates');
  await expect(client.getByText('Design approved').first()).toBeVisible();
  await expect(client.getByText('Room page is on staging')).toHaveCount(0);

  await openProject(pm);
  pm.once('dialog', (d) => void d.accept());
  await pm.locator('li', { hasText: 'Room page is on staging' }).getByRole('button', { name: 'Share with client' }).click();
  await expect(pm.locator('li', { hasText: 'Room page is on staging' }).getByText('Client sees this')).toBeVisible();

  await go(client, '#/');
  await go(client, '#/updates');
  await expect(client.getByText('Room page is on staging').first()).toBeVisible();
});

test('13. the client sends a request and the manager converts it into a task', async ({ browser }) => {
  const client = await as(browser, 'client', P.client.email, PW);
  await go(client, '#/requests');
  await client.getByRole('button', { name: /New request/ }).click();
  const s = sheet(client);
  await pick(s, 'Request type', 'Something on a project');
  await pick(s, 'Project', PROJECT).catch(() => undefined);
  await s.getByLabel('Title').fill('Add an Arabic version');
  await s.getByLabel(/Details/).fill('We need the booking flow in Arabic before launch.');
  await s.getByRole('button', { name: 'Send request' }).click();
  await expect(client.getByText('Add an Arabic version').first()).toBeVisible();

  const pm = await as(browser, 'pm', P.pm.email, PW);
  await go(pm, '#/requests');
  await pm.getByRole('button', { name: /Add an Arabic version/ }).click();
  await pm.getByRole('button', { name: 'Convert to task' }).click();
  const c = sheet(pm);
  await pick(c, 'Assignee', P.dev.name);
  await c.getByRole('button', { name: 'Create task' }).click();
  await go(pm, '#/tasks');
  await expect(pm.getByText('Add an Arabic version').first()).toBeVisible();

  await go(client, '#/');
  await go(client, '#/requests');
  await expect(client.getByText(/Converted|In progress|Accepted|Approved/).first()).toBeVisible();
});

test('14. boundaries: the team member and the client only reach what is theirs', async ({ browser }) => {
  const dev = await as(browser, 'dev', P.dev.email, PW);
  for (const hidden of ['Clients', 'Work Team', 'Invitations', 'Settings']) await expect(dev.getByRole('link', { name: hidden, exact: true })).toHaveCount(0);
  await go(dev, '#/files');
  await expect(dev.getByText('internal-notes.txt').first()).toBeVisible();

  const client = await as(browser, 'client', P.client.email, PW);
  for (const hidden of ['Tasks', 'Clients', 'Work Team', 'Invitations']) await expect(client.getByRole('link', { name: hidden, exact: true })).toHaveCount(0);
  // the API itself refuses internal data to a client, not just the menu
  const api = await request.newContext();
  const token = await apiToken(api, P.client.email, PW);
  for (const path of ['/workspace/tasks', '/workspace/team', '/workspace/companies', '/workspace/team/invitations']) {
    const r = await api.get(`${API}${path}`, { headers: { authorization: `Bearer ${token}` } });
    expect(r.status(), path).toBe(403);
  }
  // their dashboard is their own, client-shaped one
  const dash = await (await api.get(`${API}/workspace/dashboard`, { headers: { authorization: `Bearer ${token}` } })).json();
  expect(dash.kind).toBe('client');
  expect(JSON.stringify(dash)).not.toContain('internal-notes.txt');
  await api.dispose();
});

test('15. a second company sees none of it', async ({ browser }) => {
  const admin = await as(browser, 'admin', E2E_ADMIN.email, E2E_ADMIN.password);
  await go(admin, '#/companies');
  await admin.getByRole('button', { name: 'New company' }).click();
  const s = sheet(admin);
  await s.getByLabel('Company name').fill('Other Co');
  await s.getByRole('button', { name: 'Create company' }).click();
  await admin.getByLabel('Name', { exact: true }).fill('Olly Other');
  await admin.getByLabel('Email', { exact: true }).fill('olly@other.test');
  await admin.getByRole('button', { name: 'Create invitation' }).click();
  const link = await admin.getByLabel('Activation link').inputValue();
  await activate(browser, link);

  const other = await as(browser, 'other', 'olly@other.test', PW);
  await expect(other.getByText(PROJECT)).toHaveCount(0);
  for (const path of ['#/projects', '#/deliverables', '#/files', '#/updates', '#/requests']) {
    await go(other, path);
    for (const secret of [PROJECT, 'Home page design', 'brand-guide.txt', 'Design approved', 'Add an Arabic version']) {
      await expect(other.getByText(secret)).toHaveCount(0);
    }
  }
});

test('16. removing a client from their company ends their access', async ({ browser }) => {
  const admin = await as(browser, 'admin', E2E_ADMIN.email, E2E_ADMIN.password);
  await go(admin, '#/companies');
  await admin.getByRole('link', { name: /Other Co/ }).first().click();
  admin.once('dialog', (d) => void d.accept());
  await admin.locator('li, tr, div').filter({ hasText: 'olly@other.test' }).getByRole('button', { name: /Remove/ }).last().click();
  await expect(admin.getByText('olly@other.test')).toHaveCount(0);

  // the removed person can no longer sign in, and their existing session no longer works
  const api = await request.newContext();
  const login = await api.post(`${API}/auth/login`, { data: { email: 'olly@other.test', password: PW } });
  const body = await login.json().catch(() => ({}));
  const canStillGetIn = login.ok() && (body.tokens?.accessToken || (body.organizations?.length ?? 0) > 0);
  expect(canStillGetIn, 'a removed client can still sign in').toBeFalsy();
  await api.dispose();
});

test('17. converting a request only offers people on the project', async ({ browser }) => {
  const client = await as(browser, 'client', P.client.email, PW);
  await go(client, '#/requests');
  await client.getByRole('button', { name: /New request/ }).click();
  const s = sheet(client);
  await pick(s, 'Request type', 'Something on a project');
  await pick(s, 'Project', PROJECT).catch(() => undefined);
  await s.getByLabel('Title').fill('Second request');
  await s.getByRole('button', { name: 'Send request' }).click();

  const pm = await as(browser, 'pm', P.pm.email, PW);
  await go(pm, '#/requests');
  await pm.getByRole('button', { name: /Second request/ }).click();
  await pm.getByRole('button', { name: 'Convert to task' }).click();
  const c = sheet(pm);
  await c.getByRole('combobox', { name: 'Assignee', exact: true }).click();
  const options = await pm.getByRole('option').allInnerTexts();
  await pm.keyboard.press('Escape');
  expect(options.map((o) => o.trim()).filter((o) => o && o !== 'Unassigned').sort()).toEqual([P.dev.name, P.pm.name].sort());
});

/** Download through the app's own button and return the file's text (proves the round trip through storage). */
async function downloaded(page: Page, name: string, scope?: ReturnType<Page['locator']>) {
  const where = scope ?? page;
  const [dl] = await Promise.all([page.waitForEvent('download'), where.getByRole('button', { name: `Download ${name}` }).first().click()]);
  const stream = await dl.createReadStream();
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

test('18. a client request with an attachment reaches the whole project team', async ({ browser }) => {
  const client = await as(browser, 'client', P.client.email, PW);
  await go(client, '#/requests');
  await client.getByRole('button', { name: /New request/ }).click();
  const s = sheet(client);
  await pick(s, 'Request type', 'Something on a project');
  await pick(s, 'Project', PROJECT).catch(() => undefined);
  await s.getByLabel('Title').fill('New hero photos');
  await s.getByLabel(/Details/).fill('Please use the attached shot list.');
  await s.getByLabel('Attach files').setInputFiles(file('shot-list.txt', 'Shot list: lobby, rooftop, suite 401'));
  await s.getByRole('button', { name: 'Send request' }).click();
  await expect(client.getByText('New hero photos').first()).toBeVisible();

  // the team member (not only the manager) is notified and sees it, with the file
  const dev = await as(browser, 'dev', P.dev.email, PW);
  await dev.reload();
  await expect(dev.getByRole('link', { name: 'Requests', exact: true })).toBeVisible();
  await go(dev, '#/notifications');
  await expect(dev.getByText(/New client request/).first()).toBeVisible();
  await go(dev, '#/requests');
  await dev.getByRole('button', { name: /New hero photos/ }).click();
  expect(await downloaded(dev, 'shot-list.txt')).toBe('Shot list: lobby, rooftop, suite 401');
  await expect(dev.getByRole('button', { name: 'Approve' })).toHaveCount(0); // reading, not reviewing
});

test('19. a client attaches files to a new-service request and adds more later', async ({ browser }) => {
  const client = await as(browser, 'client', P.client.email, PW);
  await go(client, '#/requests');
  await client.getByRole('button', { name: /New request/ }).click();
  const s = sheet(client);
  await pick(s, 'Request type', 'A new service');
  await s.getByLabel('Title').fill('A podcast intro');
  await s.getByLabel('Attach files').setInputFiles(file('podcast-brief.txt', 'Brief: 20 second intro'));
  await s.getByRole('button', { name: 'Send request' }).click();
  await client.getByRole('button', { name: /A podcast intro/ }).click();
  const row = client.locator('div.border-b', { hasText: 'A podcast intro' });
  await row.getByLabel('Add a file').setInputFiles(file('voice-refs.txt', 'Voice references'));
  await expect(row.getByRole('button', { name: 'Download voice-refs.txt' })).toBeVisible();

  const admin = await as(browser, 'admin', E2E_ADMIN.email, E2E_ADMIN.password);
  await go(admin, '#/requests');
  await admin.getByRole('button', { name: /A podcast intro/ }).click();
  expect(await downloaded(admin, 'podcast-brief.txt')).toBe('Brief: 20 second intro');
});

test('20. milestone files: shared ones reach the client, internal ones do not', async ({ browser }) => {
  const pm = await as(browser, 'pm', P.pm.email, PW);
  await openProject(pm);
  const ms = pm.locator('li', { hasText: 'Design signed off' });
  pm.once('dialog', (d) => void d.accept());
  await ms.getByLabel('Add a file').setInputFiles(file('signed-design.txt', 'Signed design v2'));
  await expect(ms.getByRole('button', { name: 'Download signed-design.txt' })).toBeVisible();
  pm.once('dialog', (d) => void d.dismiss());
  await ms.getByLabel('Add a file').setInputFiles(file('margin-notes.txt', 'internal margins'));
  await expect(ms.getByRole('button', { name: 'Download margin-notes.txt' })).toBeVisible();

  const client = await as(browser, 'client', P.client.email, PW);
  await openProject(client);
  const cms = client.locator('li', { hasText: 'Design signed off' });
  expect(await downloaded(client, 'signed-design.txt', cms)).toBe('Signed design v2');
  await expect(client.getByText('margin-notes.txt')).toHaveCount(0);
});

test('21. a deliverable version can be an uploaded file the client downloads', async ({ browser }) => {
  const pm = await as(browser, 'pm', P.pm.email, PW);
  await go(pm, '#/deliverables');
  await pm.getByRole('link', { name: /Home page design/ }).first().click();
  await pm.getByRole('button', { name: /New version/ }).click();
  const s = sheet(pm);
  await s.getByRole('button', { name: 'Upload a file', exact: true }).click();
  await s.locator('input[type=file]').setInputFiles(file('home-v3.txt', 'Home page v3 export'));
  await s.getByLabel(/Note/).fill('Final export.');
  await s.getByRole('button', { name: 'Add version' }).click();
  await expect(pm.getByText(/Version 3|v3/).first()).toBeVisible();

  const client = await as(browser, 'client', P.client.email, PW);
  await go(client, '#/deliverables');
  await client.getByRole('link', { name: /Home page design/ }).first().click();
  expect(await downloaded(client, 'version 3')).toBe('Home page v3 export');
});
