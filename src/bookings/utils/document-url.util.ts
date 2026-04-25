export function buildBookingDocumentDownloadUrl(
  bookingId: string,
  documentId: string,
): string {
  const safeBookingId = bookingId.trim();
  const safeDocumentId = documentId.trim();

  if (!safeBookingId || !safeDocumentId) {
    return '';
  }

  // Prefix matches the global NestJS prefix (`api`) and default URI version (`v1`).
  return `/api/v1/bookings/${safeBookingId}/documents/${safeDocumentId}/download`;
}
