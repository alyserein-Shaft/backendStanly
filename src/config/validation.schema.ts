import * as Joi from 'joi';

export const validationSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'production', 'test').default('development'),
  PORT: Joi.number().default(3000),
  DATABASE_URL: Joi.string().required(),
  DIRECT_URL: Joi.string().optional(),
  JWT_SECRET: Joi.string().required(),
  JWT_EXPIRATION: Joi.string().default('7d'),

  // Email configuration
  SENDGRID_API_KEY: Joi.string().optional(),
  EMAIL_FROM: Joi.string().email().optional(),

  // Payment configuration
  PAYMOB_API_KEY: Joi.string().optional(),
  PAYMOB_SECRET_KEY: Joi.string().optional(),
  PAYMOB_INTEGRATION_ID: Joi.string().optional(),
  PAYMOB_WEBHOOK_SECRET: Joi.string().optional(),

  // Security
  ALLOWED_ORIGINS: Joi.string().optional(),

  // Application settings
  BOOKING_PENDING_TTL_MINUTES: Joi.number().default(30),
});
