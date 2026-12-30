import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database.module.js';
import { Support, SupportGuard } from './support.js';
import { Notices, SoundPreferences } from './notices.js';
import { LanguagePreferences } from './language.js';

@Module({
  imports: [DatabaseModule],
  controllers: [Support, Notices, SoundPreferences, LanguagePreferences],
  providers: [SupportGuard],
})
export class SupportModule {}
