import {
  INestApplication,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient, Role } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  private shutdownHooksInitialized = false;

  constructor(private readonly configService: ConfigService) {
    const databaseUrl = configService.get<string>('DATABASE_URL');

    if (!databaseUrl) {
      throw new Error(
        'DATABASE_URL is not configured. Please set it in your environment variables before starting the application.',
      );
    }

    super({
      errorFormat: 'pretty',
      datasources: {
        db: {
          url: databaseUrl,
        },
      },
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    await this.ensureSuperAdmin();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  async enableShutdownHooks(app: INestApplication): Promise<void> {
    if (this.shutdownHooksInitialized) {
      return;
    }

    this.shutdownHooksInitialized = true;

    const shutdown = async (signal?: string) => {
      this.logger.log(`Shutting down application${signal ? ` due to ${signal}` : ''}...`);
      await app.close();
    };

    process.once('beforeExit', () => shutdown('beforeExit'));
    process.once('SIGINT', async () => {
      await shutdown('SIGINT');
      process.exit(0);
    });
    process.once('SIGTERM', () => shutdown('SIGTERM'));
  }

  private async ensureSuperAdmin(): Promise<void> {
    const email = this.configService.get<string>('SUPERADMIN_EMAIL');
    const password = this.configService.get<string>('SUPERADMIN_PASSWORD');
    const name = this.configService.get<string>('SUPERADMIN_NAME') ?? 'Super Admin';

    if (!email || !password) {
      this.logger.warn(
        'SUPERADMIN_EMAIL or SUPERADMIN_PASSWORD not set. Skipping superadmin bootstrap.',
      );
      return;
    }

    const existing = await this.user.findUnique({ where: { email } });
    if (existing) {
      if (existing.role !== Role.SUPERADMIN) {
        await this.user.update({
          where: { id: existing.id },
          data: { role: Role.SUPERADMIN },
        });
        this.logger.log(`Promoted existing user ${email} to SUPERADMIN role.`);
      }
      return;
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    await this.user.create({
      data: {
        email,
        password: hashedPassword,
        name,
        role: Role.SUPERADMIN,
      },
    });

    this.logger.log(`Seeded superadmin account for ${email}.`);
  }
}
