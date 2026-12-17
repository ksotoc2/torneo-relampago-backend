import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AdminGuard } from './auth/admin.guard';
import { AuthController } from './auth/auth.controller';
import { FirebaseAdminService } from './auth/firebase-admin.service';
import { DatabaseService } from './db/database.service';
import { TournamentsController } from './tournaments/tournaments.controller';
import { TournamentsService } from './tournaments/tournaments.service';

@Module({
  controllers: [AppController, AuthController, TournamentsController],
  providers: [
    DatabaseService,
    FirebaseAdminService,
    AdminGuard,
    TournamentsService,
  ],
})
export class AppModule {}
