import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import * as admin from 'firebase-admin';
import { DatabaseService } from '../db/database.service';

export interface AuthenticatedUser {
  uid: string;
  email: string;
  name: string;
  picture: string;
  isAdmin: boolean;
}

@Injectable()
export class FirebaseAdminService {
  private readonly logger = new Logger(FirebaseAdminService.name);
  private readonly app: admin.app.App;

  constructor(private readonly db: DatabaseService) {
    const projectId = process.env.GCP_PROJECT_ID || 'vivid-unity-slhpf';
    if (admin.apps.length > 0) {
      this.app = admin.apps[0]!;
    } else {
      this.app = admin.initializeApp({ projectId });
      this.logger.log(`Firebase Admin initialized for project ${projectId}`);
    }
  }

  async verifyBearerToken(authHeader?: string): Promise<AuthenticatedUser> {
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Token de autenticación requerido');
    }

    const idToken = authHeader.slice(7).trim();
    if (!idToken) {
      throw new UnauthorizedException('Token vacío');
    }

    try {
      const decoded = await this.app.auth().verifyIdToken(idToken);
      const email = (decoded.email || '').toLowerCase().trim();
      if (!email) {
        throw new UnauthorizedException(
          'La cuenta de Google no incluye un correo electrónico verificado',
        );
      }

      const isAdmin = await this.isAdminEmail(email);

      return {
        uid: decoded.uid,
        email,
        name: decoded.name || email.split('@')[0],
        picture: decoded.picture || '',
        isAdmin,
      };
    } catch (err) {
      if (err instanceof UnauthorizedException) throw err;
      this.logger.warn(
        `Invalid Firebase ID token: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw new UnauthorizedException('Sesión inválida o expirada');
    }
  }

  async isAdminEmail(email: string): Promise<boolean> {
    const normalized = email.toLowerCase().trim();
    const rows = await this.db.select<{ id: number; email: string }>('admins', {
      email: normalized,
    });
    return rows.length > 0;
  }
}
