import 'reflect-metadata';
import { Controller, Get, Module, UseGuards } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { getRepositoryToken } from '@nestjs/typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { User } from '../../users/entities/user.entity.js';
import { Public } from '../decorators/public.decorator.js';
import { UserRole, UserStatus } from '../enums.js';
import { AdminGuard } from './admin.guard.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';

const findOne = vi.fn();

@Controller()
class TestController {
  @Get('user')
  user() {
    return 'ok';
  }

  @UseGuards(AdminGuard)
  @Get('admin')
  admin() {
    return 'ok';
  }

  @Public()
  @Get('public')
  open() {
    return 'ok';
  }
}

@Module({
  imports: [JwtModule.register({ secret: 'rahasia-khusus-tes' })],
  controllers: [TestController],
  providers: [
    { provide: getRepositoryToken(User), useValue: { findOne } },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
  ],
})
class TestModule {}

describe('JwtAuthGuard', () => {
  let app: INestApplication;
  let url: string;
  let adminToken: string;

  const status = async (path: string, token?: string) =>
    (await fetch(`${url}/${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} }))
      .status;
  const account = (over: Partial<User> = {}) => ({
    id: 'u1',
    email: 'a@b.c',
    role: UserRole.ADMIN,
    status: UserStatus.ACTIVE,
    ...over,
  });

  beforeAll(async () => {
    app = await NestFactory.create(TestModule, { logger: false });
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
    adminToken = app.get(JwtService).sign({ sub: 'u1', email: 'a@b.c', role: UserRole.ADMIN });
  });
  afterAll(() => app.close());
  beforeEach(() => {
    findOne.mockReset();
  });

  it('menerima akun aktif', async () => {
    findOne.mockResolvedValue(account());
    expect(await status('user', adminToken)).toBe(200);
    expect(await status('admin', adminToken)).toBe(200);
  });

  it('401 untuk akun yang disuspend walau tokennya masih berlaku', async () => {
    findOne.mockResolvedValue(account({ status: UserStatus.SUSPENDED }));
    expect(await status('user', adminToken)).toBe(401);
  });

  it('401 untuk akun yang sudah dihapus', async () => {
    findOne.mockResolvedValue(null);
    expect(await status('user', adminToken)).toBe(401);
  });

  it('memakai role dari database, bukan dari token', async () => {
    findOne.mockResolvedValue(account({ role: UserRole.USER }));
    expect(await status('admin', adminToken)).toBe(403);
    expect(await status('user', adminToken)).toBe(200);
  });

  it('gangguan database tidak dianggap sesi berakhir', async () => {
    findOne.mockRejectedValue(new Error('db mati'));
    expect(await status('user', adminToken)).toBe(500);
  });

  it('endpoint publik dan token salah tidak membaca database', async () => {
    expect(await status('public')).toBe(200);
    expect(await status('user')).toBe(401);
    expect(await status('user', 'salah')).toBe(401);
    expect(findOne).not.toHaveBeenCalled();
  });
});
