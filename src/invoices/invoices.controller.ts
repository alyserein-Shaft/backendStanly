import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { InvoicesService } from './invoices.service';
import { GenerateInvoiceDto } from './dto/generate-invoice.dto';
import { InvoiceResponseDto } from './dto/invoice-response.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { SanitizedUser } from '../users/users.service';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '@prisma/client';

@ApiTags('invoices')
@ApiBearerAuth()
@Controller('bookings/:bookingId/invoices')
export class InvoicesController {
  constructor(private readonly invoicesService: InvoicesService) {}

  @Post()
  @Roles(Role.USER, Role.SUPERADMIN)
  @ApiOperation({
    summary: 'Generate an invoice for the booking.',
    description:
      'Builds a structured invoice capturing seat-level pricing and taxes. Call once per booking after seats are reserved and before payment is finalized.',
  })
  @ApiCreatedResponse({ type: InvoiceResponseDto })
  create(
    @CurrentUser() user: SanitizedUser,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
    @Body() dto: GenerateInvoiceDto,
  ): Promise<InvoiceResponseDto> {
    return this.invoicesService.generateInvoice(user, bookingId, dto);
  }

  @Get()
  @Roles(Role.USER, Role.SUPERADMIN)
  @ApiOperation({
    summary: 'List invoices associated with the booking.',
    description:
      'Returns historical invoices for the booking, enabling travelers and admins to review billing artifacts or download PDFs in the future.',
  })
  @ApiOkResponse({ type: [InvoiceResponseDto] })
  list(
    @CurrentUser() user: SanitizedUser,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
  ): Promise<InvoiceResponseDto[]> {
    return this.invoicesService.listInvoices(user, bookingId);
  }

  @Get(':invoiceId')
  @Roles(Role.USER, Role.SUPERADMIN)
  @ApiOperation({
    summary: 'Retrieve a specific invoice.',
    description:
      'Fetch a single invoice document by ID. Use to populate invoice detail views or to confirm payment amount during reconciliation.',
  })
  @ApiOkResponse({ type: InvoiceResponseDto })
  getById(
    @CurrentUser() user: SanitizedUser,
    @Param('bookingId', ParseUUIDPipe) bookingId: string,
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
  ): Promise<InvoiceResponseDto> {
    return this.invoicesService.getInvoice(user, bookingId, invoiceId);
  }
}
