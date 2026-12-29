import { describe, expect, it, vi } from 'vitest';
import { Brand } from '../brands/entities/brand.entity.js';
import { CanvaAccount } from '../canva-accounts/entities/canva-account.entity.js';
import { CanvaConnection } from '../canva/entities/canva-connection.entity.js';
import { MediaAsset } from '../media/entities/media-asset.entity.js';
import { OAuthState } from '../oauth-tokens/entities/oauth-state.entity.js';
import { OauthToken } from '../oauth-tokens/entities/oauth-token.entity.js';
import { SocialAccount } from '../social-accounts/entities/social-account.entity.js';
import { User } from './entities/user.entity.js';
import { UsersService } from './users.service.js';

function setup() {
  const rows = new Map<unknown, unknown[]>([
    [Brand, [{ id: 'b1' }]],
    [MediaAsset, [{ storageKey: 'a.png', thumbnail: 'a-kecil.png' }, { storageKey: 'b.png', thumbnail: null }]],
    [SocialAccount, [{ id: 's1' }]],
    [CanvaAccount, [{ id: 'c1' }]],
  ]);
  const manager = {
    find: vi.fn(async (entity: unknown) => rows.get(entity)),
    delete: vi.fn(async (_entity: unknown, _where: any) => undefined),
  };
  const repository = {
    findOne: vi.fn(async () => ({ id: 'u1' })),
    manager: { transaction: vi.fn((work: any) => work(manager)) },
  };
  const chat = { deleteAllConversations: vi.fn(async () => undefined) };
  const storage = { delete: vi.fn(async (_key: string) => undefined) };
  const service = new UsersService(
    repository as any,
    { log: vi.fn() } as any,
    chat as any,
    storage as any,
  );
  return { service, manager, repository, chat, storage };
}

describe('UsersService.remove', () => {
  it('menghapus user, token, koneksi Canva, dan file', async () => {
    const { service, manager, storage } = setup();
    await service.remove('u1');
    expect(manager.delete.mock.calls.map(([entity]) => entity)).toEqual([
      OauthToken,
      CanvaConnection,
      OAuthState,
      User,
    ]);
    expect(manager.delete.mock.calls[0][1].ownerId.value).toEqual(['s1', 'c1']);
    expect(storage.delete.mock.calls.map(([key]) => key)).toEqual(['a.png', 'a-kecil.png', 'b.png']);
  });

  it('riwayat chat gagal dihapus -> akun belum tersentuh', async () => {
    const { service, repository, chat, storage } = setup();
    chat.deleteAllConversations.mockRejectedValueOnce(new Error('agent mati'));
    await expect(service.remove('u1')).rejects.toThrow('agent mati');
    expect(repository.manager.transaction).not.toHaveBeenCalled();
    expect(storage.delete).not.toHaveBeenCalled();
  });

  it('transaksi gagal -> file tidak dihapus', async () => {
    const { service, manager, storage } = setup();
    manager.delete.mockRejectedValueOnce(new Error('db'));
    await expect(service.remove('u1')).rejects.toThrow('db');
    expect(storage.delete).not.toHaveBeenCalled();
  });
});
