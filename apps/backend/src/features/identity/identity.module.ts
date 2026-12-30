import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database.module.js';
import { Social } from './social.js';
import { Invitations } from './invitations.js';
import { FirstAdmin } from './first-admin.js';
import { PanelAuth } from './panel-auth.js';
import { AddressesController } from './addresses.controller.js';
import { RolesController } from './roles.controller.js';
import { CustomerAuth } from './customer-auth.js';
import { OtpMail } from './otp-mail.js';
import { ProfileController } from './profile.controller.js';

@Module({
  imports: [DatabaseModule],
  controllers: [
    Social,
    Invitations,
    FirstAdmin,
    PanelAuth,
    AddressesController,
    RolesController,
    CustomerAuth,
    ProfileController,
  ],
  providers: [OtpMail],
  exports: [OtpMail],
})
export class IdentityModule {}
