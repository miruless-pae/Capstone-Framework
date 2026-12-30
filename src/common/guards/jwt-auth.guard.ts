import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { UserStatus } from '../enums.js';

interface JwtPayload {
  sub: string;
}

// Dipasang global (APP_GUARD di AuthModule): semua route butuh header
// `Authorization: Bearer <token>` kecuali yang diberi @Public().
// Status dan role dibaca dari database, bukan dari token, supaya suspend, hapus akun, dan
// perubahan role oleh admin langsung berlaku.
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly reflector: Reflector,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const [type, token] = (request.headers.authorization ?? '').split(' ');
    if (type !== 'Bearer' || !token) {
      throw new UnauthorizedException('Token tidak ditemukan');
    }

    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(token);
    } catch {
      throw new UnauthorizedException('Token tidak valid atau sudah kedaluwarsa');
    }

    // akun yang sudah dihapus (soft delete) tidak ikut terbaca
    const user = await this.userRepository.findOne({
      where: { id: payload.sub },
      select: { id: true, email: true, role: true, status: true },
    });
    if (user?.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Akun tidak aktif');
    }
    request.user = { id: user.id, email: user.email, role: user.role };
    return true;
  }
}
