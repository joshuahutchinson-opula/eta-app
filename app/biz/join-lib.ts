// app/biz/join-lib.ts — what each missing item means, in the owner's words
// and the admin's, and where the owner fixes it (lib/biz approvalMissing,
// goLiveMissing). Shared by Join's in-review screen, Listing and Admin.
export const MISSING_TEXT: Record<string, { owner: string; admin: string; fix: (id: string) => string }> = {
  name: { owner: 'Add your business name', admin: 'Business name', fix: id => `/biz/${id}/listing` },
  photos: { owner: 'Add photos', admin: 'Photos', fix: id => `/biz/${id}/listing` },
  phone: { owner: 'Add a phone number guests can call', admin: 'Phone number', fix: id => `/biz/${id}/listing` },
  hours: { owner: 'Set opening hours', admin: 'Opening hours', fix: id => `/biz/${id}/listing` },
  labels: { owner: 'Pick your labels', admin: 'Labels', fix: id => `/biz/${id}/listing` },
  menu_or_prices: { owner: 'Add your menu or a price range', admin: 'Menu or price range', fix: id => `/biz/${id}/listing` },
  owner_id: { owner: 'Verify your ID (ETA app → Settings → Privacy)', admin: 'Owner verifies their ID', fix: () => '/account/id-check' },
  bank_details: { owner: 'Add bank details and TRN', admin: 'Bank account and TRN', fix: id => `/biz/${id}/settings#bank` },
  agreement: { owner: 'Accept the vendor agreement', admin: 'Vendor agreement', fix: id => `/biz/${id}/settings` },
  licence: { owner: 'Upload your licence for ETA to check', admin: 'Licence checked by ETA', fix: id => `/biz/${id}/settings` },
}
/** The owner's own to-dos come first, then what ETA checks. */
export const APPROVAL_ORDER = ['name', 'photos', 'phone', 'hours', 'owner_id', 'bank_details', 'agreement', 'licence'] as const
