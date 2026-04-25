import { Controller, Get, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import { Public } from '../auth/decorators/public.decorator';

interface HealthComponent {
  status: 'up' | 'down';
  message?: string;
}

interface HealthResponse {
  status: 'ok' | 'error';
  components: {
    database: HealthComponent;
    storage: HealthComponent;
  };
  timestamp: string;
}

@ApiTags('monitoring')
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storageService: StorageService,
  ) {}

  @Get()
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Service health probe',
    description:
      'Returns aggregated health information for critical dependencies such as the database and storage layer. ' +
      'Useful for uptime monitors and load balancer health checks.',
  })
  @ApiOkResponse({
    description:
      'Health report indicating overall status and the state of individual components. ' +
      'Any component reported as `down` should be investigated before accepting traffic.',
    schema: {
      example: {
        status: 'ok',
        components: {
          database: { status: 'up' },
          storage: { status: 'up' },
        },
        timestamp: '2025-09-30T12:34:56.000Z',
      },
    },
  })
  async check(): Promise<HealthResponse> {
    const database: HealthComponent = await this.checkDatabase();
    const storage: HealthComponent = await this.checkStorage();

    const status: HealthResponse['status'] =
      database.status === 'up' && storage.status === 'up' ? 'ok' : 'error';

    return {
      status,
      components: {
        database,
        storage,
      },
      timestamp: new Date().toISOString(),
    };
  }

  private async checkDatabase(): Promise<HealthComponent> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'up' };
    } catch (error) {
      return {
        status: 'down',
        message: (error as Error).message ?? 'Database check failed.',
      };
    }
  }

  private async checkStorage(): Promise<HealthComponent> {
    const isAccessible = await this.storageService.ensureRootAccessible();

    if (isAccessible) {
      return { status: 'up' };
    }

    return {
      status: 'down',
      message: 'Storage root is not accessible or failed to initialize.',
    };
  }
}
