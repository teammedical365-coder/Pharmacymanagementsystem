export interface BillingBranchInfo {
  id: string;
  name: string;
  code: string;
  isMainBranch: boolean;
  pharmacyRegistrationNumber?: string;
  gstin: string;
  dlNumber: string;
  drugLicense20B?: string;
  drugLicense21B?: string;
  address: string;
  phone: string;
}

export interface InventoryItem {
  id: string;
  name: string;
  salt: string;
  genericName?: string;
  category: string;
  scheduleCategory?: string;
  manufacturer: string;
  packSize: string;
  stock: number;
  unit: string;
  unitsPerStrip: number;
  buyingPrice: number;
  sellingPrice: number;
  ptr?: number | null;
  ptc?: number | null;
  cgstPercent: number;
  sgstPercent: number;
  hsnCode: string;
  minStockAlertLevel: number;
  rackLocation: string;
  batchNumber: string;
  expiryDate: string | null;
  mfgDate: string | null;
  vendorId: string | null;
  vendorName: string;
  purchaseQty: number;
  freeQty: number;
  discountType: "Percentage" | "Flat Amount";
  discountValue: number;
  isMultiDose: boolean;
  packVolume: number;
  billingType: "PROPORTIONAL" | "FULL_UNIT";
  status: "In Stock" | "Low Stock" | "Out of Stock";
  createdAt: string;
  branchName?: string;
  branchCode?: string;
}

export interface VendorRecord {
  id: string;
  vendorName: string;
  contactPerson: string;
  phone: string;
  gstin: string;
  dlNumber: string;
  address: string;
  status: "ACTIVE" | "INACTIVE";
  invoiceFormatProfile?: {
    confirmedCount?: number;
    lastInvoiceNumber?: string;
    columnMappings?: Record<string, string>;
  };
  createdAt: string;
}

export interface PharmacyBillItem {
  inventoryId: string;
  medicineName: string;
  salt: string;
  batchNumber: string;
  expiryDate: string | null;
  hsnCode: string;
  unit: string;
  unitsPerStrip: number;
  billingUnit: "PACK" | "LOOSE";
  qty: number;
  deductedStockUnits: number;
  unitRate: number;
  buyingRate: number;
  cgstPercent: number;
  sgstPercent: number;
  gstPercent: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  lineTotal: number;
}

export interface PharmacyBillRecord {
  id: string;
  billNo: string;
  patientName: string;
  patientPhone: string;
  doctorName: string;
  prescriptionRef: string;
  items: PharmacyBillItem[];
  discountPercent: number;
  discountAmount: number;
  subtotal: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  grandTotal: number;
  paymentMode: "CASH" | "UPI" | "CARD" | "ONLINE";
  branchSnapshot: {
    name: string;
    code: string;
    pharmacyRegistrationNumber?: string;
    gstin: string;
    dlNumber: string;
    drugLicense20B?: string;
    drugLicense21B?: string;
    address: string;
    phone: string;
  };
  createdByName: string;
  createdAt: string;
  notes?: string;
  branchName?: string;
  branchCode?: string;
}

export interface PurchaseInvoiceRecord {
  id: string;
  vendorId: string | null;
  vendorName: string;
  vendorGST: string;
  vendorDL: string;
  vendorAddress?: string;
  vendorPhone?: string;
  invoiceNumber: string;
  invoiceDate: string | null;
  uploadDate: string;
  uploadTime: string;
  status: "Pending" | "Completed" | "Partially Imported" | "Cancelled";
  totalMedicines: number;
  importedMedicines: number;
  skippedMedicines: number;
  failedMedicines: number;
  remainingMedicines: number;
  purchaseQty: number;
  freeQty: number;
  taxableAmount: number;
  discountAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  grandTotal: number;
  isRevisedDuplicate?: boolean;
  uploadedPDF?: {
    originalName: string;
    size: number;
  };
  pdfFileId?: string;
  pdfFilePath?: string;
  pdfUrl?: string;
  pdfFileName?: string;
  pdfSizeBytes?: number;
  extractionMeta?: {
    method?: string;
    pageCount?: number;
    ocrUsed?: boolean;
    overallConfidence?: number;
    mathMismatch?: boolean;
    warnings?: string[];
  };
  remarks?: string;
  branchName?: string;
  branchCode?: string;
  createdAt: string;
}

export interface PurchaseInvoiceReviewRow {
  rowNumber: number;
  medicineName: string;
  rawMedicineName: string;
  salt: string;
  genericName?: string;
  category: string;
  scheduleCategory?: string;
  manufacturer: string;
  packSize: string;
  unit: string;
  unitsPerStrip: number;
  hsnCode: string;
  batch: string;
  expiry: string;
  expiryRaw: string;
  mfgDate: string;
  purchaseQty: number | null;
  freeQty: number;
  purchaseRate: number | null;
  ptr?: number | null;
  ptc?: number | null;
  mrp: number | null;
  discount: number | null;
  discountType: "Percentage" | "Flat Amount";
  gst: number | null;
  cgst: number | null;
  sgst: number | null;
  amount: number | null;
  confidence?: number;
  fieldConfidence?: Record<string, number>;
  warnings?: string[];
  suggestedMatches?: Array<{
    inventoryId: string;
    name: string;
    batchNumber: string;
    stock: number;
    score: number;
  }>;
  matchedInventoryId: string | null;
  importAction: "create_new" | "link_existing" | "skip";
  included: boolean;
  originalExtracted?: Record<string, unknown> | null;
  status?: string;
  errorMessage?: string;
}

export interface VendorReturnRecord {
  id: string;
  returnNo: string;
  vendorId: string;
  vendorName: string;
  invoiceNo: string;
  items: Array<{
    inventoryId: string;
    medicineName: string;
    batchNumber: string;
    qty: number;
    unitRate: number;
    gstPercent: number;
    returnAmount: number;
  }>;
  totalReturnAmount: number;
  reason: string;
  returnDate: string;
  status: string;
  createdAt: string;
}

export interface ConsumptionLogRecord {
  id: string;
  medicineName: string;
  batchNumber: string;
  quantity: number;
  reason: string;
  givenTo: string;
  unitCost: number;
  date: string;
  recordedBy?: {
    name: string;
    email: string;
  } | null;
}

export interface CollectionsSummaryResponse {
  summary: {
    totalGrossSales: number;
    totalReturnsRefunded: number;
    totalVendorReturnsValue?: number;
    netCollection: number;
    cashAmount: number;
    upiAmount: number;
    cardAmount: number;
    onlineAmount: number;
    cogs: number;
    grossProfit: number;
    billCount: number;
  };
  topSellingItems: Array<{
    medicineName: string;
    quantity: number;
    totalRevenue: number;
  }>;
  recentTransactions: Array<{
    id: string;
    billNo: string;
    patientName: string;
    paymentMode: string;
    amount: number;
    createdAt: string;
    branchName?: string;
    branchCode?: string;
  }>;
  branchBreakdown?: Array<{
    branchId: string;
    branchName: string;
    branchCode: string;
    bills: number;
    sales: number;
    profit: number;
  }>;
}
