import { Logger, ValidationPipe, VersioningType } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { PrismaService } from './prisma/prisma.service';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  const apiPrefix = 'api';
  app.setGlobalPrefix(apiPrefix);

  // Enable API versioning
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
  });

  // Disable Helmet CSP for development to allow Swagger UI to work
  const isDevelopment = process.env.NODE_ENV !== 'production';
  if (isDevelopment) {
    app.use(helmet({ contentSecurityPolicy: false }));
  } else {
    app.use(
      helmet({
        contentSecurityPolicy: {
          directives: {
            defaultSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
            imgSrc: ["'self'", 'data:', 'validator.swagger.io'],
          },
        },
      }),
    );
  }

  // Configure CORS
  app.enableCors({
    origin: true, // Allow all origins in development
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept', 'X-Requested-With'],
    exposedHeaders: ['Authorization'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const docsPath = `${apiPrefix}/v1/docs`;

  const config = new DocumentBuilder()
    .setTitle('API Core')
    .setDescription('API for core functionalities')
    .setVersion('1.0')
    .addServer('/', 'Relative to current origin')
    .addServer('http://localhost:3000', 'Local development')
    .addServer('https://gaber-airplans.onrender.com', 'Production')
    .addBearerAuth({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
      in: 'header',
    })
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup(docsPath, app, document, {
    swaggerOptions: {
      persistAuthorization: true,
    },
  });

  const port = process.env.PORT || 3000;
  const prismaService = app.get(PrismaService);
  await prismaService.enableShutdownHooks(app);
  await app.listen(port);
  Logger.log(`🚀 Application is running at http://localhost:${port}/${apiPrefix}/v1`);
  Logger.log(`📚 Swagger docs available at http://localhost:${port}/${docsPath}`);
}

bootstrap();
