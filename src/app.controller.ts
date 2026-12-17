import { Controller, Get } from '@nestjs/common';
import { DatabaseService } from './db/database.service';

@Controller()
export class AppController {
  constructor(private readonly db: DatabaseService) {}

  @Get('health')
  health() {
    return {
      status: 'ok',
      service: 'torneo-relampago-backend',
      databaseMode: this.db.getMode(),
      timestamp: new Date().toISOString(),
    };
  }
}
