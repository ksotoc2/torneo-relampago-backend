import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseIntPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { IsEmail, IsOptional, IsString, MaxLength } from 'class-validator';
import { DatabaseService } from '../db/database.service';
import { AdminGuard } from './admin.guard';
import {
  AuthenticatedUser,
  FirebaseAdminService,
} from './firebase-admin.service';

class AddAdminDto {
  @IsEmail({}, { message: 'Ingresa un correo electrónico válido' })
  @MaxLength(254)
  email!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  displayName?: string;
}

@Controller()
export class AuthController {
  constructor(
    private readonly firebaseAdmin: FirebaseAdminService,
    private readonly db: DatabaseService,
  ) {}

  @Get('auth/me')
  async me(@Headers('authorization') authorization?: string) {
    if (!authorization || !authorization.startsWith('Bearer ')) {
      return {
        authenticated: false,
        isAdmin: false,
        email: null,
        name: null,
        picture: null,
      };
    }

    const user = await this.firebaseAdmin.verifyBearerToken(authorization);
    return {
      authenticated: true,
      ...user,
    };
  }

  @Get('admins')
  @UseGuards(AdminGuard)
  async listAdmins() {
    return this.db.select('admins', {}, 'created_at.asc');
  }

  @Post('admins')
  @UseGuards(AdminGuard)
  async addAdmin(
    @Body() dto: AddAdminDto,
    @Req() req: { user: AuthenticatedUser },
  ) {
    const email = dto.email.toLowerCase().trim();
    const existing = await this.db.select('admins', { email });
    if (existing.length > 0) {
      throw new BadRequestException(
        `El correo ${email} ya está registrado como administrador.`,
      );
    }

    const [created] = await this.db.insert('admins', {
      email,
      display_name: (dto.displayName || '').trim(),
      created_by: req.user.email,
    });
    return created;
  }

  @Delete('admins/:id')
  @UseGuards(AdminGuard)
  async removeAdmin(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: { user: AuthenticatedUser },
  ) {
    const allAdmins = await this.db.select<{ id: number; email: string }>(
      'admins',
    );
    if (allAdmins.length <= 1) {
      throw new BadRequestException(
        'Debe existir al menos un administrador en el sistema.',
      );
    }

    const target = allAdmins.find((a) => Number(a.id) === id);
    if (!target) {
      throw new BadRequestException('Administrador no encontrado.');
    }
    if (target.email.toLowerCase() === req.user.email.toLowerCase()) {
      throw new BadRequestException(
        'No puedes eliminar tu propia cuenta de administrador mientras estás conectado.',
      );
    }

    await this.db.delete('admins', { id });
    return { deleted: true, id };
  }
}
