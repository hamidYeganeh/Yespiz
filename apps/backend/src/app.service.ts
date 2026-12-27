import { Injectable } from '@nestjs/common';

@Injectable()
export class AppService {
  liveness() {
    return { status: 'ok' } as const;
  }
}
