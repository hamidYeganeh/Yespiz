import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { Database } from './database.js';

describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService, Database],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  it('does not expose database failures', async () => {
    const db = { transaction: vi.fn().mockRejectedValue(new Error('private')) };
    const controller = new AppController(
      new AppService(),
      db as unknown as Database,
    );
    await expect(controller.ready()).rejects.toThrow('Database unavailable');
  });

  describe('liveness', () => {
    it('reports the process is alive', () => {
      expect(appController.live()).toEqual({ status: 'ok' });
    });
  });
});
