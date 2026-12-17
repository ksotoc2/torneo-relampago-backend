import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { FirebaseAdminService } from './firebase-admin.service';

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly firebaseAdmin: FirebaseAdminService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const user = await this.firebaseAdmin.verifyBearerToken(
      request.headers?.authorization,
    );

    if (!user.isAdmin) {
      throw new ForbiddenException(
        `La cuenta ${user.email} no tiene permisos de administrador.`,
      );
    }

    request.user = user;
    return true;
  }
}
