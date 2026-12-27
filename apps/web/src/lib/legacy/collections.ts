/**
 * Existing Firestore collection names from the two legacy applications.
 * V2 deliberately reads/writes these collections in place; no parallel database
 * or bulk migration is introduced by the application layer.
 */
export const LEGACY_COLLECTIONS = {
  users: "users",
  books: "books",
  bookAssets: "bookAssets",
  purchases: "purchases",
  combos: "combos",
  subjectPackages: "subjectPackages",
  packageMaterials: "packageMaterials",
  packageMaterialAssets: "packageMaterialAssets",
  packageDemoViews: "packageDemoViews",
  manualPackageAccess: "manualPackageAccess",
  manualCourseAccess: "manualCourseAccess",
  paymentOrders: "paymentOrders",
  coupons: "coupons",
  referralCodes: "referralCodes",
  manualAccess: "manualAccess",
  manualPaidAccess: "manualPaidAccess",
  ytAccessGrants: "ytAccessGrants",
  ytPasswordAttempts: "ytPasswordAttempts",
  notifications: "notifications",
  universityNotices: "universityNotices",
  resultAlertRegistrations: "resultAlertRegistrations",
  resultAlertJobs: "resultAlertJobs",
  resultAlertLogs: "resultAlertLogs",
  resultAlertSources: "resultAlertSources",
  resultRegistrations: "result_registrations",
  resultQueue: "result_queue",
  resultOutputs: "result_outputs",
  resultSources: "result_sources",
  resultLogs: "result_logs",
  apiAttemptLimits: "apiAttemptLimits"
} as const;

export type LegacyCollectionName =
  (typeof LEGACY_COLLECTIONS)[keyof typeof LEGACY_COLLECTIONS];
