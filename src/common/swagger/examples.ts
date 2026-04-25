/**
 * Comprehensive Swagger examples for better API documentation
 */

export const SwaggerExamples = {
  // Auth Examples
  Auth: {
    registerRequest: {
      name: 'John Smith',
      email: 'john.smith@example.com',
      password: 'SecureP@ss123!',
    },
    registerResponse: {
      id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
      name: 'John Smith',
      email: 'john.smith@example.com',
      role: 'USER',
      emailVerified: false,
    },
    loginRequest: {
      email: 'john.smith@example.com',
      password: 'SecureP@ss123!',
    },
    loginResponse: {
      accessToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
      user: {
        id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
        email: 'john.smith@example.com',
        role: 'USER',
        emailVerified: true,
      },
    },
  },

  // Trip Examples
  Trips: {
    createRequest: {
      airlineName: 'Egypt Air',
      flightNumber: 'MS123',
      direction: 'OUTBOUND',
      origin: 'Cairo International Airport (CAI)',
      destination: 'Dubai International Airport (DXB)',
      departureDate: '2025-10-15',
      departureTime: '08:00',
      arrivalDate: '2025-10-15',
      arrivalTime: '12:30',
      basePrice: 299.99,
  infantPrice: 59.99,
      currency: 'USD',
      totalSeats: 180,
      seats: [
        {
          seatNumber: '1A',
          seatClass: 'FIRST',
          position: 'WINDOW',
          extraLegroom: true,
          priceAdjustment: 500,
        },
        {
          seatNumber: '10B',
          seatClass: 'ECONOMY',
          position: 'MIDDLE',
          extraLegroom: false,
          priceAdjustment: 0,
        },
      ],
      returnTrip: {
        departureDate: '2025-10-22',
        departureTime: '09:00',
        arrivalDate: '2025-10-22',
        arrivalTime: '13:20',
      },
    },
    searchQuery: {
      from: 'Cairo',
      to: 'Dubai',
      direction: 'OUTBOUND',
      departureFrom: '2025-10-15T00:00:00.000Z',
      departureTo: '2025-10-20T23:59:59.000Z',
      minPrice: 200,
      maxPrice: 500,
      airline: 'Egypt',
    },
    tripResponse: {
      id: 'b2c3d4e5-f6a7-8901-bcde-f12345678901',
      airlineName: 'Egypt Air',
      flightNumber: 'MS123',
      direction: 'OUTBOUND',
      origin: 'Cairo International Airport (CAI)',
      destination: 'Dubai International Airport (DXB)',
      departureTime: '2025-10-15T08:00:00.000Z',
      arrivalTime: '2025-10-15T12:30:00.000Z',
      basePrice: 299.99,
  infantPrice: 59.99,
      currency: 'USD',
      totalSeats: 180,
      availableSeats: 145,
      returnTripId: null,
      createdAt: '2025-10-01T10:00:00.000Z',
      updatedAt: '2025-10-01T10:00:00.000Z',
      seats: [
        {
          id: 'c3d4e5f6-a7b8-9012-cdef-123456789012',
          seatNumber: '1A',
          seatClass: 'FIRST',
          position: 'WINDOW',
          isAvailable: true,
          extraLegroom: true,
          priceAdjustment: 500,
          seatPrice: 799.99,
        },
      ],
    },
  },

  // Booking Examples
  Bookings: {
    createRequest: {
      tripId: 'b2c3d4e5-f6a7-8901-bcde-f12345678901',
      seatIds: ['4d0b2d1b-55da-46a6-a1a9-7d0612088372'],
      passengers: [
        {
          type: 'ADULT',
          name: 'John Smith',
          passportNumberOrIdNumber: 'A12345678',
          files: [
            {
              type: 'PASSPORT',
              originalFilename: 'john-passport.jpg',
              mimeType: 'image/jpeg',
              base64Content: '<base64>',
            },
          ],
        },
        {
          type: 'INFANT',
          name: 'Emma Smith',
          passportNumberOrIdNumber: 'A12345678',
          files: [],
        },
      ],
    },
    bookingResponse: {
      id: 'd4e5f6a7-b8c9-0123-def1-234567890123',
      referenceCode: 'BK-1N7X2M9-A4F',
      userId: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
      tripId: 'b2c3d4e5-f6a7-8901-bcde-f12345678901',
      status: 'PENDING',
      channel: 'ONLINE',
      totalAmount: 299.99,
      currency: 'USD',
      seatCount: 1,
      infantCount: 1,
      infantTotalAmount: 49.99,
      passengers: [
        {
          type: 'ADULT',
          name: 'John Smith',
          passportNumberOrIdNumber: 'A12345678',
          files: [
            {
              id: 'f1b2c3d4-e5f6-7890-abcd-ef1234567890',
              type: 'PASSPORT',
              originalFilename: 'john-passport.jpg',
              mimeType: 'image/jpeg',
              downloadUrl:
                '/api/v1/bookings/d4e5f6a7-b8c9-0123-def1-234567890123/documents/f1b2c3d4-e5f6-7890-abcd-ef1234567890/download',
              size: 245678,
              description: null,
              createdAt: '2025-10-02T14:30:00.000Z',
            },
          ],
        },
        {
          type: 'INFANT',
          name: 'Emma Smith',
          passportNumberOrIdNumber: 'A12345678',
          files: [],
        },
      ],
      seats: [
        {
          seatNumber: '10B',
          effectivePrice: 299.99,
        },
      ],
      createdAt: '2025-10-02T14:30:00.000Z',
      updatedAt: '2025-10-02T14:30:00.000Z',
    },
  },

  // Payment Examples
  Payments: {
    createIntentRequest: {
      provider: 'PAYMOB',
      amount: 299.99,
      currency: 'EGP',
    },
    paymentResponse: {
      id: 'e5f6a7b8-c9d0-1234-ef12-345678901234',
      bookingId: 'd4e5f6a7-b8c9-0123-def1-234567890123',
      provider: 'PAYMOB',
      status: 'PENDING',
      amount: 299.99,
      currency: 'EGP',
      providerOrderId: '123456789',
      providerTransactionId: null,
      providerPayload: {
        payment_url: 'https://accept.paymob.com/api/acceptance/iframes/123456?payment_token=abc123',
        payment_token: 'abc123',
      },
      createdAt: '2025-10-02T14:35:00.000Z',
      updatedAt: '2025-10-02T14:35:00.000Z',
    },
  },

  // Invoice Examples
  Invoices: {
    generateRequest: {
      dueDate: '2025-10-09T23:59:59.000Z',
      taxRate: 0.14,
      notes: 'Payment due within 7 days',
    },
    invoiceResponse: {
      id: 'f6a7b8c9-d0e1-2345-f123-456789012345',
      invoiceNumber: 'INV-2025-001234',
      bookingId: 'd4e5f6a7-b8c9-0123-def1-234567890123',
      status: 'DRAFT',
      subtotal: 299.99,
      taxRate: 0.14,
      taxAmount: 42.0,
      total: 341.99,
      currency: 'USD',
      issueDate: '2025-10-02T00:00:00.000Z',
      dueDate: '2025-10-09T23:59:59.000Z',
      notes: 'Payment due within 7 days',
      lineItems: [
        {
          id: 'a1b2c3d4-e5f6-7890-1234-567890abcdef',
          description: 'Flight Ticket - Seat 10B',
          quantity: 1,
          unitPrice: 299.99,
          total: 299.99,
        },
      ],
      createdAt: '2025-10-02T14:40:00.000Z',
      updatedAt: '2025-10-02T14:40:00.000Z',
    },
  },

  // Error Examples
  Errors: {
    badRequest: {
      statusCode: 400,
      message: ['email must be a valid email address', 'password must be at least 8 characters'],
      error: 'Bad Request',
      timestamp: '2025-10-02T15:00:00.000Z',
      path: '/api/v1/auth/register',
    },
    unauthorized: {
      statusCode: 401,
      message: 'Unauthorized',
      timestamp: '2025-10-02T15:00:00.000Z',
      path: '/api/v1/bookings',
    },
    forbidden: {
      statusCode: 403,
      message: 'Forbidden resource',
      error: 'Forbidden',
      timestamp: '2025-10-02T15:00:00.000Z',
      path: '/api/v1/admin/users',
    },
    notFound: {
      statusCode: 404,
      message: 'Booking not found.',
      error: 'Not Found',
      timestamp: '2025-10-02T15:00:00.000Z',
      path: '/api/v1/bookings/invalid-id',
    },
    conflict: {
      statusCode: 409,
      message: 'Unique constraint failed on: email',
      prismaCode: 'P2002',
      timestamp: '2025-10-02T15:00:00.000Z',
      path: '/api/v1/auth/register',
    },
    validationError: {
      statusCode: 422,
      message: 'Departure time must be in the future',
      error: 'Unprocessable Entity',
      timestamp: '2025-10-02T15:00:00.000Z',
      path: '/api/v1/trips',
    },
  },
};

/**
 * Common Swagger response decorators
 */
export const SwaggerResponses = {
  created: (description: string) => ({
    status: 201,
    description,
  }),
  success: (description: string) => ({
    status: 200,
    description,
  }),
  noContent: (description: string = 'Operation successful') => ({
    status: 204,
    description,
  }),
  badRequest: (description: string = 'Invalid request parameters') => ({
    status: 400,
    description,
    schema: {
      example: SwaggerExamples.Errors.badRequest,
    },
  }),
  unauthorized: (description: string = 'Authentication required') => ({
    status: 401,
    description,
    schema: {
      example: SwaggerExamples.Errors.unauthorized,
    },
  }),
  forbidden: (description: string = 'Insufficient permissions') => ({
    status: 403,
    description,
    schema: {
      example: SwaggerExamples.Errors.forbidden,
    },
  }),
  notFound: (description: string = 'Resource not found') => ({
    status: 404,
    description,
    schema: {
      example: SwaggerExamples.Errors.notFound,
    },
  }),
  conflict: (description: string = 'Resource already exists') => ({
    status: 409,
    description,
    schema: {
      example: SwaggerExamples.Errors.conflict,
    },
  }),
};
