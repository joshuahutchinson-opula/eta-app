// lib/booking-events.ts
// Side effects of a booking reaching COMPLETED. Callers must only invoke
// this on the transition into COMPLETED (never on an already-completed
// booking), which is what keeps every award here exactly-once.


export async function onBookingCompleted(bookingId: string): Promise<void> {
  // Spec 1: points are credited when the booking is paid from the wallet
  // (payFromWallet), pending for 3 days; nothing more is added on completion.
  void bookingId
}
