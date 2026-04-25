import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'crypto';
import { PaymobWebhookDto } from './dto/paymob-webhook.dto';
import {
  PaymobTransactionsQueryDto,
  PaymobTransactionsPageDto,
  PaymobTransactionDto,
} from './dto/paymob-transactions.dto';

interface PaymobAuthResponse {
  token: string;
}

interface PaymobOrderResponse {
  id: number;
}

interface PaymobPaymentKeyResponse {
  token: string;
}

interface PaymobBillingData {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  city?: string;
  country?: string;
}

export interface PaymobPaymentSession {
  orderId: string;
  paymentKey: string;
  iframeUrl: string;
  raw: Record<string, unknown>;
}

interface RawPaymobTransaction {
  id?: number | string;
  amount_cents?: number;
  currency?: string;
  success?: boolean;
  pending?: boolean;
  is_voided?: boolean;
  is_refunded?: boolean;
  integration_id?: number | string;
  created_at?: string;
  processed_at?: string;
  updated_at?: string;
  order?: {
    id?: number | string;
    merchant_order_id?: string;
  } | null;
  source_data?: {
    type?: string;
    pan?: string;
    sub_type?: string;
  } | null;
}

interface RawPaymobTransactionsResponse {
  data?: RawPaymobTransaction[];
  items?: RawPaymobTransaction[];
  transactions?: RawPaymobTransaction[];
  total?: number;
  per_page?: number;
  limit?: number;
  current_page?: number;
  page?: number;
  count?: number;
  previous_page?: number | null;
  next_page?: number | null;
  pagination?: {
    total?: number;
    count?: number;
    per_page?: number;
    current_page?: number;
    total_pages?: number;
  };
}

@Injectable()
export class PaymobService {
  private readonly logger = new Logger(PaymobService.name);
  private readonly baseUrl: string;

  constructor(private readonly configService: ConfigService) {
    this.baseUrl = this.configService.get<string>('PAYMOB_API_BASE') ?? 'https://accept.paymob.com';
  }

  async createPaymentSession(params: {
    amountCents: number;
    currency: string;
    merchantOrderId: string;
    billing: PaymobBillingData;
  }): Promise<PaymobPaymentSession> {
    const authToken = await this.authenticate();
    const order = await this.registerOrder(
      authToken,
      params.amountCents,
      params.currency,
      params.merchantOrderId,
    );
    const paymentKey = await this.generatePaymentKey(
      authToken,
      params.amountCents,
      params.currency,
      order.id,
      params.merchantOrderId,
      params.billing,
    );
    const iframeUrl = this.buildIframeUrl(paymentKey.token);

    return {
      orderId: order.id.toString(),
      paymentKey: paymentKey.token,
      iframeUrl,
      raw: {
        order,
        paymentKey,
      },
    };
  }

  verifySignature(payload: PaymobWebhookDto, providedSignature: string): boolean {
    if (!providedSignature) {
      return false;
    }

    const secret =
      this.configService.get<string>('PAYMOB_HMAC') ??
      this.configService.get<string>('PAYMOB_HMAC_SECRET');
    if (!secret) {
      this.logger.warn('Paymob HMAC secret is not configured; webhook validation failed.');
      return false;
    }

    const { obj } = payload;
    const fields = [
      obj.amount_cents ?? '',
      obj.created_at ?? '',
      obj.currency ?? '',
      `${obj.error_occured}`,
      `${obj.has_parent_transaction}`,
      `${obj.id}`,
      `${obj.integration_id}`,
      `${obj.is_3d_secure}`,
      `${obj.is_auth}`,
      `${obj.is_capture}`,
      `${obj.is_refunded}`,
      `${obj.is_standalone_payment}`,
      `${obj.is_voided}`,
      obj.order?.id ? `${obj.order.id}` : '',
      obj.order?.merchant_order_id ?? '',
      obj.owner ?? '',
      `${obj.pending}`,
      obj.source_data?.pan ?? '',
      obj.source_data?.sub_type ?? '',
      obj.source_data?.type ?? '',
      `${obj.success}`,
    ];

    const expectedSignature = createHmac('sha512', secret).update(fields.join('')).digest('hex');
    return expectedSignature === providedSignature;
  }

  buildIframeUrl(paymentToken: string): string {
    const iframeId = this.configService.get<string>('PAYMOB_IFRAME_ID');
    if (!iframeId) {
      throw new Error('PAYMOB_IFRAME_ID is not configured.');
    }

    return `${this.baseUrl}/api/acceptance/iframes/${iframeId}?payment_token=${paymentToken}`;
  }

  async listTransactions(query: PaymobTransactionsQueryDto): Promise<PaymobTransactionsPageDto> {
    const authToken = await this.authenticate();

    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;

    const searchParams = new URLSearchParams();
    searchParams.set('page', page.toString());
    searchParams.set('per_page', pageSize.toString());

    if (query.merchantOrderId) {
      searchParams.set('merchant_order_id', query.merchantOrderId);
    }

    if (query.status) {
      searchParams.set('status', query.status);
    }

    if (query.fromDate) {
      searchParams.set('from', query.fromDate);
    }

    if (query.toDate) {
      searchParams.set('to', query.toDate);
    }

    const url = `${this.baseUrl}/api/acceptance/transactions?${searchParams.toString()}`;
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${authToken}`,
        Accept: 'application/json',
      },
    });

    if (!response.ok) {
      const body = await response.text();
      this.logger.error(`Failed to list Paymob transactions: ${body}`);
      throw new Error('Unable to retrieve Paymob transactions.');
    }

    const payload = (await response.json()) as RawPaymobTransactionsResponse;
    const rawTransactions = this.extractTransactions(payload);
    const meta = this.extractPaginationMeta(payload, rawTransactions.length, page, pageSize);

    const normalized: PaymobTransactionDto[] = rawTransactions.map((transaction) => ({
      id: transaction.id ? String(transaction.id) : 'unknown',
      amountCents: transaction.amount_cents ?? 0,
      currency: transaction.currency ?? 'EGP',
      success: transaction.success ?? false,
      pending: transaction.pending ?? false,
      isVoided: transaction.is_voided ?? false,
      isRefunded: transaction.is_refunded ?? false,
      orderId: transaction.order?.id ? String(transaction.order.id) : null,
      merchantOrderId: transaction.order?.merchant_order_id ?? null,
      integrationId: transaction.integration_id != null ? String(transaction.integration_id) : null,
      createdAt: transaction.created_at ?? transaction.updated_at ?? new Date().toISOString(),
      processedAt: transaction.processed_at ?? null,
      sourceType: transaction.source_data?.type ?? transaction.source_data?.sub_type ?? null,
      sourceMaskedPan: transaction.source_data?.pan ?? null,
    }));

    return {
      data: normalized,
      meta,
    };
  }

  private extractTransactions(payload: RawPaymobTransactionsResponse): RawPaymobTransaction[] {
    if (Array.isArray(payload.data)) {
      return payload.data;
    }

    if (Array.isArray(payload.items)) {
      return payload.items;
    }

    if (Array.isArray(payload.transactions)) {
      return payload.transactions;
    }

    if (payload && typeof payload === 'object') {
      const possibleArray = Object.values(payload).find((value) => Array.isArray(value)) as
        | RawPaymobTransaction[]
        | undefined;
      if (Array.isArray(possibleArray)) {
        return possibleArray;
      }
    }

    this.logger.warn(
      'Paymob transactions response did not contain an items array; returning empty list.',
    );
    return [];
  }

  private extractPaginationMeta(
    payload: RawPaymobTransactionsResponse,
    count: number,
    fallbackPage: number,
    fallbackPerPage: number,
  ) {
    const pagination = payload.pagination ?? {};
    const total = pagination.total ?? payload.total ?? count;
    const perPage = pagination.per_page ?? payload.per_page ?? payload.limit ?? fallbackPerPage;
    const currentPage =
      pagination.current_page ?? payload.current_page ?? payload.page ?? fallbackPage;
    const totalPages =
      pagination.total_pages ?? (perPage > 0 ? Math.max(1, Math.ceil(total / perPage)) : 1);

    return {
      total,
      count: pagination.count ?? payload.count ?? count,
      perPage,
      currentPage,
      totalPages,
    };
  }

  private async authenticate(): Promise<string> {
    const apiKey = this.configService.get<string>('PAYMOB_API_KEY');
    if (!apiKey) {
      throw new Error('PAYMOB_API_KEY is not configured.');
    }

    const response = await fetch(`${this.baseUrl}/api/auth/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: apiKey }),
    });

    if (!response.ok) {
      const body = await response.text();
      this.logger.error(`Failed to authenticate with Paymob: ${body}`);
      throw new Error('Unable to authenticate with Paymob.');
    }

    const data = (await response.json()) as PaymobAuthResponse;
    return data.token;
  }

  private async registerOrder(
    authToken: string,
    amountCents: number,
    currency: string,
    merchantOrderId: string,
  ): Promise<PaymobOrderResponse> {
    const response = await fetch(`${this.baseUrl}/api/ecommerce/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        auth_token: authToken,
        delivery_needed: false,
        amount_cents: amountCents,
        currency,
        merchant_order_id: merchantOrderId,
        items: [],
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      this.logger.error(`Failed to register Paymob order: ${body}`);
      throw new Error('Unable to register Paymob order.');
    }

    return (await response.json()) as PaymobOrderResponse;
  }

  private async generatePaymentKey(
    authToken: string,
    amountCents: number,
    currency: string,
    orderId: number,
    merchantOrderId: string,
    billing: PaymobBillingData,
  ): Promise<PaymobPaymentKeyResponse> {
    const integrationId = this.configService.get<string>('PAYMOB_INTEGRATION_ID');
    if (!integrationId) {
      throw new Error('PAYMOB_INTEGRATION_ID is not configured.');
    }

    const billingData = this.normalizeBillingData(billing);

    const response = await fetch(`${this.baseUrl}/api/acceptance/payment_keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        auth_token: authToken,
        amount_cents: amountCents,
        order_id: orderId,
        currency,
        integration_id: Number(integrationId),
        expiration: 3600,
        billing_data: {
          ...billingData,
          merchant_order_id: merchantOrderId,
        },
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      this.logger.error(`Failed to generate Paymob payment key: ${body}`);
      throw new Error('Unable to generate Paymob payment key.');
    }

    return (await response.json()) as PaymobPaymentKeyResponse;
  }

  private normalizeBillingData(billing: PaymobBillingData) {
    return {
      first_name: billing.firstName ?? 'Guest',
      last_name: billing.lastName ?? 'Customer',
      email: billing.email ?? 'guest@example.com',
      phone_number: billing.phone ?? '+201000000000',
      apartment: 'NA',
      floor: 'NA',
      street: 'NA',
      building: 'NA',
      shipping_method: 'PKG',
      postal_code: '00000',
      city: billing.city ?? 'Cairo',
      country: billing.country ?? 'EG',
      state: billing.city ?? 'Cairo',
    };
  }
}
