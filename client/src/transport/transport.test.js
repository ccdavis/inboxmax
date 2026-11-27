import { afterEach, describe, expect, it, vi } from 'vitest';
import { transport as http } from './http';
import { transport as tauri } from './tauri';
import { ApiError } from '../apiError';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
import { invoke } from '@tauri-apps/api/core';

const ok = (body) => new Response(JSON.stringify(body), { status: 200 });

describe('http transport', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('scopes mailbox calls to the account', async () => {
    const fetch = vi.fn().mockImplementation(async () => ok({}));
    vi.stubGlobal('fetch', fetch);

    await http.getEmails('a/1', 123);
    await http.searchEmails('a1', 'café & co');
    await http.setWatermark('a1', 9);
    await http.forgetEmail('a1', 9);

    await http.sendEmail('a1', { to: [] });
    await http.searchContacts('o\'brien & co');
    await http.listContacts();
    await http.saveContact({ email: 's@x', name: 'S' });
    await http.deleteContact(7);
    await http.moveEmail('a1', 12, 'trash');
    await http.restoreEmail('a1', 'trash', 'id@x');
    await http.saveDraft('a1', 'd1', { body: 'x' });
    await http.deleteDraft('a1', 'd1');

    const calls = fetch.mock.calls.map(([url, init]) => [init.method ?? 'GET', url]);
    expect(calls).toEqual([
      ['GET', '/api/accounts/a%2F1/emails?since=123'],
      ['GET', '/api/accounts/a1/search?q=caf%C3%A9%20%26%20co'],
      ['PUT', '/api/accounts/a1/watermark'],
      ['DELETE', '/api/accounts/a1/remembered/9'],
      ['POST', '/api/accounts/a1/send'],
      ['GET', '/api/contacts?q=o\'brien%20%26%20co'],
      ['GET', '/api/contacts'],
      ['POST', '/api/contacts'],
      ['DELETE', '/api/contacts/7'],
      ['POST', '/api/accounts/a1/emails/12/move'],
      ['POST', '/api/accounts/a1/restore'],
      ['PUT', '/api/accounts/a1/drafts/d1'],
      ['DELETE', '/api/accounts/a1/drafts/d1'],
    ]);
  });

  it('does not send the desktop-only remember flag', async () => {
    const fetch = vi.fn().mockResolvedValue(ok({ account: {} }));
    vi.stubGlobal('fetch', fetch);
    await http.connectAccount({ email: 'a@example.com', password: 'pw', remember: true });
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ email: 'a@example.com', password: 'pw' });
  });

  it('surfaces HTTP errors when downloading an attachment', async () => {
    const fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'Attachment not found' }), { status: 404 }),
    );
    vi.stubGlobal('fetch', fetch);
    await expect(http.downloadAttachment('a1', 12, 0)).rejects.toMatchObject({
      status: 404,
      message: 'Attachment not found',
    });
  });
});

describe('tauri transport', () => {
  afterEach(() => vi.clearAllMocks());

  it('calls commands with camelCase arguments', async () => {
    invoke.mockResolvedValue([]);
    await tauri.getEmails('a1');
    await tauri.rememberEmail('a1', 5, { subject: 'S' });
    await tauri.connectAccount({ email: 'a@example.com', password: 'pw', remember: false });
    await tauri.connectDemo();
    await tauri.sendEmail('a1', { to: [] });
    await tauri.searchContacts('sar');
    await tauri.listContacts();
    await tauri.saveContact({ email: 's@x', name: 'S' });
    await tauri.deleteContact(7);
    await tauri.downloadAttachment('a1', 12, 0);
    await tauri.showInFolder('C:\\Downloads\\x.pdf');
    await tauri.moveEmail('a1', 12, 'trash');
    await tauri.restoreEmail('a1', 'trash', 'id@x');
    await tauri.listDrafts('a1');
    await tauri.saveDraft('a1', 'd1', { body: 'x' });
    await tauri.deleteDraft('a1', 'd1');

    expect(invoke.mock.calls).toEqual([
      ['list_emails', { accountId: 'a1', since: null }],
      ['remember_email', { accountId: 'a1', uid: 5, data: { subject: 'S' } }],
      ['connect_account', { request: { email: 'a@example.com', password: 'pw', remember: false } }],
      ['connect_demo', undefined],
      ['send_email', { accountId: 'a1', request: { to: [] } }],
      ['list_contacts', { query: 'sar' }],
      ['list_contacts', { query: null }],
      ['save_contact', { request: { email: 's@x', name: 'S' } }],
      ['delete_contact', { id: 7 }],
      ['save_attachment', { accountId: 'a1', uid: 12, index: 0 }],
      ['show_in_folder', { path: 'C:\\Downloads\\x.pdf' }],
      ['move_email', { accountId: 'a1', uid: 12, to: 'trash' }],
      ['restore_email', { accountId: 'a1', from: 'trash', messageId: 'id@x' }],
      ['list_drafts', { accountId: 'a1' }],
      ['save_draft', { accountId: 'a1', draftId: 'd1', content: { body: 'x' } }],
      ['delete_draft', { accountId: 'a1', draftId: 'd1' }],
    ]);
  });

  it('turns command errors into ApiErrors', async () => {
    invoke.mockRejectedValueOnce({ status: 401, message: 'Not authenticated' });
    const error = await tauri.listAccounts().catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 401, message: 'Not authenticated' });

    invoke.mockRejectedValueOnce('window closed');
    await expect(tauri.listAccounts()).rejects.toMatchObject({ status: 500, message: 'window closed' });
  });

  it('adds app details to the always-signed-in session', async () => {
    invoke.mockResolvedValueOnce({ version: '0.1.0', can_save_passwords: true });
    expect(await tauri.getSession()).toEqual({
      logged_in: true,
      user: null,
      app: { version: '0.1.0', can_save_passwords: true },
    });
  });
});
