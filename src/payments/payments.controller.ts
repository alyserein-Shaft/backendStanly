import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { PaymentsService } from './payments.service';
import { CreatePaymentIntentDto } from './dto/create-payment-intent.dto';
import { PaymentResponseDto } from './dto/payment-response.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { SanitizedUser } from '../users/users.service';
import { PaymobWebhookDto } from './dto/paymob-webhook.dto';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '@prisma/client';

@ApiTags('payments')
@ApiBearerAuth()
@Controller('bookings/:bookingId/payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('intent')
  @Roles(Role.USER, Role.SUPERADMIN)
  @ApiOperation({
    summary: 'Initiate a Paymob payment for the booking.',
    description:
      'Creates a hosted payment session with Paymob. Call immediately after creating a booking to redirect the traveler to the payment iframe.',
  })
  @ApiCreatedResponse({ type: PaymentResponseDto })
  createPaymentIntent(
    @CurrentUser() user: SanitizedUser,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
    @Body() dto: CreatePaymentIntentDto,
  ): Promise<PaymentResponseDto> {
    return this.paymentsService.createPaymentIntent(user, bookingId, dto);
  }

  @Get()
  @Roles(Role.USER, Role.SUPERADMIN)
  @ApiOperation({
    summary: 'List payments that were attempted for the booking.',
    description:
      'Provides a chronological view of payment attempts and statuses for troubleshooting or customer support follow-up.',
  })
  @ApiOkResponse({ type: [PaymentResponseDto] })
  listPayments(
    @CurrentUser() user: SanitizedUser,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
  ): Promise<PaymentResponseDto[]> {
    return this.paymentsService.listPayments(user, bookingId);
  }
}

@ApiTags('payments')
@Controller('payments/paymob')
export class PaymobWebhookController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('webhook')
  @Public()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Paymob webhook endpoint for transaction updates.',
    description:
      'Receives asynchronous notifications from Paymob. Validates signatures, updates payment records, and transitions the booking to `PAYMENT_SUBMITTED`.',
  })
  @ApiBody({ type: PaymobWebhookDto })
  async handleWebhook(
    @Headers('hmac') signature: string,
    @Body() payload: PaymobWebhookDto,
  ): Promise<{ received: boolean; status: PaymentResponseDto['status'] }> {
    const updated = await this.paymentsService.handlePaymobWebhook(signature, payload);
    return { received: true, status: updated.status };
  }
}
