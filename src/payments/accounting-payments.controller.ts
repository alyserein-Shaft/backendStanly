import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { PaymentsService } from './payments.service';
import {
  AccountingPaymentDetailDto,
  AccountingPaymentsPageDto,
  AccountingPaymentsQueryDto,
} from './dto/accounting-payments.dto';
import {
  PaymobTransactionsPageDto,
  PaymobTransactionsQueryDto,
} from './dto/paymob-transactions.dto';
import { Roles } from '../auth/decorators/roles.decorator';

@ApiTags('accounting')
@ApiBearerAuth()
@Controller('accounting/payments')
export class AccountingPaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Get()
  @Roles(Role.SUPERADMIN)
  @ApiOperation({
    summary: 'Superadmin-only: List payments for back-office reconciliation.',
    description:
      'Requires a SUPERADMIN bearer token. Provides a paginated ledger of all captured payment attempts with traveler context so supervisors can reconcile bookings, invoices, and provider statements.',
  })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  @ApiForbiddenResponse({ description: 'Requires SUPERADMIN role.' })
  @ApiOkResponse({ type: AccountingPaymentsPageDto })
  listPayments(@Query() query: AccountingPaymentsQueryDto): Promise<AccountingPaymentsPageDto> {
    return this.paymentsService.listPaymentsForAccountant(query);
  }

  @Get('provider/paymob')
  @Roles(Role.SUPERADMIN)
  @ApiOperation({
    summary: 'Superadmin-only: Pull the latest Paymob transactions.',
    description:
      'Requires a SUPERADMIN bearer token. Queries Paymob directly to surface settlement data (success, pending, failed) for auditing and cross-checking against the local ledger.',
  })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  @ApiForbiddenResponse({ description: 'Requires SUPERADMIN role.' })
  @ApiOkResponse({ type: PaymobTransactionsPageDto })
  listPaymobTransactions(
    @Query() query: PaymobTransactionsQueryDto,
  ): Promise<PaymobTransactionsPageDto> {
    return this.paymentsService.fetchPaymobTransactions(query);
  }

  @Get(':paymentId')
  @Roles(Role.SUPERADMIN)
  @ApiOperation({
    summary: 'Superadmin-only: Retrieve detailed payment insight.',
    description:
      'Requires a SUPERADMIN bearer token. Fetches the raw provider payload, booking reference, and traveler contact so accountants can investigate disputes or chargebacks.',
  })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  @ApiForbiddenResponse({ description: 'Requires SUPERADMIN role.' })
  @ApiOkResponse({ type: AccountingPaymentDetailDto })
  getPaymentDetail(
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
  ): Promise<AccountingPaymentDetailDto> {
    return this.paymentsService.getPaymentDetailForAccountant(paymentId);
  }
}
