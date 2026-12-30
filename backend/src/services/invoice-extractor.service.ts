import {
  InvoiceParseError,
  enrichMedicineMetadata,
  normalizeHeaderText,
  parseExpiryValue,
  parseIndianNumber,
  parseInvoice,
  validatePdfBuffer,
  type ParsedInvoiceItem,
  type ParsedInvoiceMetadata,
} from "../utils/invoice-parser.js";

export const MAX_INVOICE_PDF_BYTES = 10 * 1024 * 1024;

export function validateInvoicePdfUpload(params: {
  buffer: Buffer;
  mimeType?: string;
  maxBytes?: number;
}): void {
  const maxBytes = params.maxBytes ?? MAX_INVOICE_PDF_BYTES;
  if (params.mimeType !== undefined) {
    const normalizedMime = String(params.mimeType)
      .toLowerCase()
      .split(";")[0]
      .trim();
    if (normalizedMime !== "application/pdf") {
      throw new InvoiceParseError(
        "INVALID_FILE_TYPE",
        "Only PDF files (application/pdf) are supported for smart invoice import."
      );
    }
  }
  validatePdfBuffer(params.buffer, { maxBytes });
}

export interface ExistingInventoryCandidate {
  _id: unknown;
  name: string;
  salt?: string;
  category?: string;
  unit?: string;
  unitsPerStrip?: number;
  batchNumber?: string;
  stock?: number;
  buyingPrice?: number;
  sellingPrice?: number;
  expiryDate?: Date | string | null;
}

export interface VendorCandidate {
  _id: unknown;
  vendorName: string;
  gstin?: string;
  dlNumber?: string;
  invoiceFormatProfile?: {
    columnMappings?: Record<string, string>;
    confirmedCount?: number;
  };
}

export interface CandidateMatch {
  source: "inventory";
  inventoryId: string;
  name: string;
  salt: string;
  batchNumber: string;
  stock: number;
  unit: string;
  unitsPerStrip: number;
  score: number;
  isExactMatch: boolean;
}

const STOP_MED_WORDS = new Set([
  "tab",
  "tabs",
  "tablet",
  "tablets",
  "cap",
  "caps",
  "capsule",
  "capsules",
  "inj",
  "injection",
  "syp",
  "syrup",
  "gel",
  "cream",
  "ointment",
  "drops",
  "drop",
  "vial",
  "amp",
  "powder",
  "solution",
  "bottle",
  "strip",
  "strips",
  "box",
  "pack",
  "ml",
  "mg",
  "mcg",
  "gm",
]);

export function normalizeMedicineForMatch(name: string): string {
  return String(name || "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !STOP_MED_WORDS.has(w))
    .join(" ")
    .trim();
}

export function computeMedicineSimilarity(nameA: string, nameB: string): number {
  const a = normalizeMedicineForMatch(nameA);
  const b = normalizeMedicineForMatch(nameB);
  if (!a || !b) return 0;
  if (a === b) return 1.0;
  if (a.includes(b) || b.includes(a)) {
    const shorter = Math.min(a.length, b.length);
    const longer = Math.max(a.length, b.length);
    return 0.72 + (shorter / longer) * 0.22;
  }

  const tokensA = new Set(a.split(" "));
  const tokensB = new Set(b.split(" "));
  let inter = 0;
  tokensA.forEach((t) => {
    if (tokensB.has(t)) inter += 1;
  });
  const union = new Set([...tokensA, ...tokensB]).size;
  return union === 0 ? 0 : inter / union;
}

export function findMedicineCandidateMatches(
  extractedItem: { medicineName?: string; rawMedicineName?: string },
  existingInventory: ExistingInventoryCandidate[] = []
): CandidateMatch[] {
  const name =
    extractedItem.medicineName || extractedItem.rawMedicineName || "";
  if (!name) return [];

  const matches: CandidateMatch[] = [];
  for (const inv of existingInventory) {
    const score = computeMedicineSimilarity(name, inv.name);
    if (score >= 0.45) {
      matches.push({
        source: "inventory",
        inventoryId: String(inv._id),
        name: inv.name,
        salt: inv.salt || "",
        batchNumber: inv.batchNumber || "",
        stock: Number(inv.stock) || 0,
        unit: inv.unit || "Tablets",
        unitsPerStrip: Number(inv.unitsPerStrip) || 1,
        score: Number(score.toFixed(2)),
        isExactMatch: score >= 0.92,
      });
    }
  }

  matches.sort((a, b) => b.score - a.score);
  return matches.slice(0, 5);
}

export function scoreAndValidateRow(
  item: ParsedInvoiceItem,
  method = "native_coordinates"
): {
  confidence: number;
  fieldConfidence: Record<string, number>;
  warnings: string[];
  validationStatus: "invalid" | "needs_review" | "ready";
} {
  const warnings: string[] = [];
  const fieldConfidence: Record<string, number> = {};

  if (!item.medicineName || item.medicineName.length < 2) {
    fieldConfidence.medicineName = 0;
    warnings.push("Missing medicine name");
  } else {
    fieldConfidence.medicineName = method === "ocr_gemini" ? 84 : 95;
  }

  if (
    item.purchaseQty === null ||
    item.purchaseQty === undefined ||
    Number(item.purchaseQty) <= 0
  ) {
    fieldConfidence.purchaseQty = 0;
    warnings.push("Missing or zero purchase quantity");
  } else {
    fieldConfidence.purchaseQty = method === "ocr_gemini" ? 85 : 96;
  }

  if (
    item.purchaseRate === null ||
    item.purchaseRate === undefined ||
    Number(item.purchaseRate) <= 0
  ) {
    fieldConfidence.purchaseRate = 0;
    warnings.push("Missing purchase rate (PTR)");
  } else {
    fieldConfidence.purchaseRate = method === "ocr_gemini" ? 84 : 95;
  }

  if (item.batch) {
    fieldConfidence.batch = method === "ocr_gemini" ? 82 : 95;
  } else {
    fieldConfidence.batch = 35;
    warnings.push("Batch number not found");
  }

  if (item.expiry) {
    fieldConfidence.expiry = 95;
    const expDate = new Date(item.expiry);
    if (!Number.isNaN(expDate.getTime()) && expDate < new Date()) {
      warnings.push("Expired batch detected — verify before importing");
    }
  } else if (item.expiryIsNA) {
    fieldConfidence.expiry = 85;
  } else {
    fieldConfidence.expiry = 25;
    warnings.push("Expiry date missing or unparseable");
  }

  if (item.mrp === null || item.mrp === undefined) {
    fieldConfidence.mrp = 40;
    warnings.push("MRP not extracted — enter selling price");
  } else if (
    item.purchaseRate !== null &&
    item.mrp < item.purchaseRate
  ) {
    fieldConfidence.mrp = 45;
    warnings.push(
      `MRP (₹${item.mrp}) is lower than Purchase Rate (₹${item.purchaseRate})`
    );
  } else {
    fieldConfidence.mrp = 94;
  }

  if (item.gst !== null && item.gst !== undefined) {
    const allowedGst = [0, 5, 12, 18, 28];
    if (!allowedGst.includes(Number(item.gst))) {
      fieldConfidence.gst = 65;
      warnings.push(`Unusual GST % (${item.gst}%) — verify`);
    } else {
      fieldConfidence.gst = 95;
    }
  } else {
    fieldConfidence.gst = 50;
  }

  const pQty = Number(item.purchaseQty) || 0;
  const rate = Number(item.purchaseRate) || 0;
  const discPct = Number(item.discount) || 0;
  const gstPct = Number(item.gst) || 0;
  const extractedAmt = item.amount !== null ? Number(item.amount) : null;

  if (pQty > 0 && rate > 0 && extractedAmt !== null && extractedAmt > 0) {
    const taxableApprox = pQty * rate * (1 - discPct / 100);
    const totalApprox = taxableApprox * (1 + gstPct / 100);
    const diffTaxable = Math.abs(taxableApprox - extractedAmt);
    const diffTotal = Math.abs(totalApprox - extractedAmt);
    const minDiff = Math.min(diffTaxable, diffTotal);
    const tolerance = Math.max(2, extractedAmt * 0.03);
    if (minDiff > tolerance) {
      warnings.push(
        `Math check: Qty (${pQty}) × Rate (₹${rate}) = ₹${taxableApprox.toFixed(2)} vs printed Amount ₹${extractedAmt.toFixed(2)}`
      );
      fieldConfidence.amount = 60;
    } else {
      fieldConfidence.amount = 97;
    }
  } else {
    fieldConfidence.amount = extractedAmt !== null ? 85 : 50;
  }

  const vals = Object.values(fieldConfidence);
  const overall = Math.round(
    vals.reduce((s, v) => s + v, 0) / Math.max(1, vals.length)
  );

  let validationStatus: "invalid" | "needs_review" | "ready" = "ready";
  if (
    !item.medicineName ||
    pQty <= 0 ||
    item.purchaseRate === null ||
    item.purchaseRate < 0
  ) {
    validationStatus = "invalid";
  } else if (warnings.length > 0 || overall < 80) {
    validationStatus = "needs_review";
  }

  return {
    confidence: overall,
    fieldConfidence,
    warnings,
    validationStatus,
  };
}

async function extractViaOptionalGeminiOCR(
  buffer: Buffer,
  options: { timeoutMs?: number } = {}
): Promise<{
  invoice: Partial<ParsedInvoiceMetadata>;
  medicines: ParsedInvoiceItem[];
  detectedHeaders: string[];
  columnMappings: Record<string, string>;
}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new InvoiceParseError(
      "SCANNED_PDF_NO_OCR",
      "This PDF appears to be a scanned image and GEMINI_API_KEY is not configured. Please upload a digital/text PDF or add items manually."
    );
  }

  const timeoutMs = options.timeoutMs ?? 45000;
  const prompt = `You are an expert Indian pharmaceutical GST invoice parser. Carefully examine every page of this pharmacy vendor purchase invoice PDF.
Do NOT invent or guess values that are not printed; use null or "" if truly illegible, and never extrapolate columns.
Extract:
1) Invoice header metadata (vendorName, vendorGST, vendorDL, vendorAddress, vendorPhone, invoiceNumber, invoiceDate YYYY-MM-DD, orderRef, taxableAmount, cgst, sgst, igst, grandTotal).
2) EVERY medicine/line item row with exact printed numbers. If Qty is written as "10+2", set purchaseQty=10 and freeQty=2. Convert dates cleanly.
Return STRICT JSON ONLY matching this schema:
{
  "invoice": {
    "vendorName": "",
    "vendorGST": "",
    "vendorDL": "",
    "vendorAddress": "",
    "vendorPhone": "",
    "invoiceNumber": "",
    "invoiceDate": "",
    "orderRef": "",
    "taxableAmount": 0,
    "cgst": 0,
    "sgst": 0,
    "igst": 0,
    "grandTotal": 0
  },
  "detectedHeaders": [],
  "medicines": [
    {
      "rowNumber": 1,
      "medicineName": "",
      "salt": "",
      "manufacturer": "",
      "hsnCode": "",
      "batch": "",
      "expiryRaw": "",
      "mfgDateRaw": "",
      "purchaseQty": null,
      "freeQty": 0,
      "mrp": null,
      "purchaseRate": null,
      "discount": null,
      "gst": null,
      "amount": null
    }
  ]
}`;

  const base64Pdf = buffer.toString("base64");
  const modelName = process.env.GEMINI_OCR_MODEL?.trim() || "gemini-2.0-flash";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  let resp: Response;
  try {
    resp = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType: "application/pdf",
                  data: base64Pdf,
                },
              },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Network error";
    if (/abort|timeout/i.test(msg)) {
      throw new InvoiceParseError(
        "OCR_TIMEOUT",
        "OCR extraction timed out. Please retry or add rows manually."
      );
    }
    throw new InvoiceParseError(
      "OCR_FAILED",
      `OCR fallback failed: ${msg}`
    );
  }

  if (!resp.ok) {
    throw new InvoiceParseError(
      "OCR_FAILED",
      `OCR service returned HTTP ${resp.status}. You can retry or add rows manually.`
    );
  }

  const payload = (await resp.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const text =
    payload.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") ||
    "";

  const cleaned = text
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();
  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new InvoiceParseError(
      "OCR_INVALID_RESPONSE",
      "OCR could not structure a medicine table from this scanned document."
    );
  }

  const parsed = JSON.parse(jsonMatch[0]) as {
    invoice?: Record<string, unknown>;
    detectedHeaders?: string[];
    medicines?: Array<Record<string, unknown>>;
  };

  const sanitizeOcrGst = (v: unknown): number | null => {
    const n = parseIndianNumber(v);
    return n !== null && Number.isFinite(n) && n >= 0 && n <= 28 ? n : null;
  };

  const rawMeds = Array.isArray(parsed.medicines) ? parsed.medicines : [];
  const medicines: ParsedInvoiceItem[] = rawMeds
    .map((m, idx) => {
      const rawName = String(m.medicineName || "").trim();
      const meta = enrichMedicineMetadata(rawName);
      const expParsed = parseExpiryValue(String(m.expiryRaw || ""));
      const mfgParsed = parseExpiryValue(String(m.mfgDateRaw || ""));

      const ocrCgst = sanitizeOcrGst(m.cgst);
      const ocrSgst = sanitizeOcrGst(m.sgst);
      const ocrIgst = sanitizeOcrGst(m.igst);
      let gst = sanitizeOcrGst(m.gst);
      if (gst === null && (ocrCgst !== null || ocrSgst !== null)) {
        gst = sanitizeOcrGst(
          Number(((ocrCgst || 0) + (ocrSgst || 0)).toFixed(2))
        );
      } else if (gst === null && ocrIgst !== null) {
        gst = ocrIgst;
      }

      return {
        rowNumber: Number(m.rowNumber) || idx + 1,
        medicineName: meta.normalizedName,
        rawMedicineName: rawName,
        salt: String(m.salt || "").trim(),
        category: meta.category,
        manufacturer: String(m.manufacturer || "").trim(),
        packSize: meta.packSize,
        unit: meta.unit,
        unitsPerStrip: meta.unitsPerStrip,
        hsnCode: String(m.hsnCode || "").trim(),
        batch: String(m.batch || "").trim(),
        expiry: expParsed.expiry,
        expiryRaw: String(m.expiryRaw || "").trim(),
        expiryIsNA: expParsed.isNA,
        mfgDate: mfgParsed.expiry || "",
        purchaseQty: parseIndianNumber(m.purchaseQty),
        freeQty: parseIndianNumber(m.freeQty) || 0,
        purchaseRate: parseIndianNumber(m.purchaseRate),
        mrp: parseIndianNumber(m.mrp),
        discount: parseIndianNumber(m.discount),
        discountType: "Percentage" as const,
        gst,
        cgst: gst !== null ? Number((gst / 2).toFixed(2)) : null,
        sgst: gst !== null ? Number((gst / 2).toFixed(2)) : null,
        igst: null,
        amount: parseIndianNumber(m.amount),
      };
    })
    .filter((m) => m.medicineName.length >= 2);

  const inv = parsed.invoice || {};
  const invDateStr = String(inv.invoiceDate || "");
  return {
    invoice: {
      vendorName: String(inv.vendorName || "").trim(),
      vendorGST: String(inv.vendorGST || "").trim(),
      vendorDL: String(inv.vendorDL || "").trim(),
      vendorAddress: String(inv.vendorAddress || "").trim(),
      vendorPhone: String(inv.vendorPhone || "").trim(),
      invoiceNumber: String(inv.invoiceNumber || "").trim(),
      invoiceDate:
        invDateStr && !Number.isNaN(new Date(invDateStr).getTime())
          ? new Date(invDateStr).toISOString()
          : null,
      orderRef: String(inv.orderRef || "").trim(),
      taxableAmount: parseIndianNumber(inv.taxableAmount) || 0,
      cgst: parseIndianNumber(inv.cgst) || 0,
      sgst: parseIndianNumber(inv.sgst) || 0,
      igst: parseIndianNumber(inv.igst) || 0,
      grandTotal: parseIndianNumber(inv.grandTotal) || 0,
    },
    medicines,
    detectedHeaders: Array.isArray(parsed.detectedHeaders)
      ? parsed.detectedHeaders
      : [],
    columnMappings: {},
  };
}

export async function processInvoiceDocument(params: {
  buffer: Buffer;
  mimeType?: string;
  vendors?: VendorCandidate[];
  existingInventory?: ExistingInventoryCandidate[];
  allowOcrFallback?: boolean;
}) {
  const {
    buffer,
    mimeType,
    vendors = [],
    existingInventory = [],
    allowOcrFallback = true,
  } = params;

  validateInvoicePdfUpload({ buffer, mimeType, maxBytes: MAX_INVOICE_PDF_BYTES });

  const initialParsed = await parseInvoice(buffer, {});

  let matchedVendor: VendorCandidate | null = null;
  const invGst = String(initialParsed.invoice?.vendorGST || "")
    .toUpperCase()
    .trim();
  const invVendorNorm = normalizeHeaderText(
    initialParsed.invoice?.vendorName || ""
  );

  if (invGst) {
    matchedVendor =
      vendors.find(
        (v) => String(v.gstin || "").toUpperCase().trim() === invGst
      ) || null;
  }
  if (!matchedVendor && invVendorNorm) {
    matchedVendor =
      vendors.find((v) => {
        const vNorm = normalizeHeaderText(v.vendorName);
        return (
          vNorm &&
          (vNorm === invVendorNorm ||
            invVendorNorm.includes(vNorm) ||
            vNorm.includes(invVendorNorm))
        );
      }) || null;
  }

  let finalParsed = initialParsed;
  const learnedMappings =
    matchedVendor?.invoiceFormatProfile?.columnMappings || null;

  if (
    learnedMappings &&
    Object.keys(learnedMappings).length > 0 &&
    !initialParsed.extractionMeta?.likelyScanned
  ) {
    const reParsed = await parseInvoice(buffer, {
      vendorColumnMappings: learnedMappings,
    });
    if (
      (reParsed.medicines?.length || 0) >=
      (initialParsed.medicines?.length || 0)
    ) {
      finalParsed = reParsed;
    }
  }

  let ocrUsed = false;
  let ocrNotice = "";

  const shouldTryOcr =
    allowOcrFallback &&
    (finalParsed.extractionMeta?.likelyScanned ||
      (finalParsed.medicines?.length || 0) === 0);

  if (shouldTryOcr) {
    try {
      const ocrResult = await extractViaOptionalGeminiOCR(buffer);
      if (ocrResult.medicines.length > 0) {
        ocrUsed = true;
        const mergedInv: ParsedInvoiceMetadata = {
          ...finalParsed.invoice,
        };
        if (ocrResult.invoice.vendorName) {
          mergedInv.vendorName = ocrResult.invoice.vendorName;
        }
        if (ocrResult.invoice.vendorGST) {
          mergedInv.vendorGST = ocrResult.invoice.vendorGST;
        }
        if (ocrResult.invoice.vendorDL) {
          mergedInv.vendorDL = ocrResult.invoice.vendorDL;
        }
        if (ocrResult.invoice.vendorAddress) {
          mergedInv.vendorAddress = ocrResult.invoice.vendorAddress;
        }
        if (ocrResult.invoice.vendorPhone) {
          mergedInv.vendorPhone = ocrResult.invoice.vendorPhone;
        }
        if (ocrResult.invoice.invoiceNumber) {
          mergedInv.invoiceNumber = ocrResult.invoice.invoiceNumber;
        }
        if (ocrResult.invoice.invoiceDate) {
          mergedInv.invoiceDate = ocrResult.invoice.invoiceDate;
        }
        if (ocrResult.invoice.orderRef) {
          mergedInv.orderRef = ocrResult.invoice.orderRef;
        }
        if (ocrResult.invoice.taxableAmount) {
          mergedInv.taxableAmount = ocrResult.invoice.taxableAmount;
        }
        if (ocrResult.invoice.cgst) mergedInv.cgst = ocrResult.invoice.cgst;
        if (ocrResult.invoice.sgst) mergedInv.sgst = ocrResult.invoice.sgst;
        if (ocrResult.invoice.igst) mergedInv.igst = ocrResult.invoice.igst;
        if (ocrResult.invoice.grandTotal) {
          mergedInv.grandTotal = ocrResult.invoice.grandTotal;
        }

        finalParsed = {
          ...finalParsed,
          invoice: {
            ...mergedInv,
            totalMedicines: ocrResult.medicines.length,
            purchaseQty: ocrResult.medicines.reduce(
              (s, m) => s + (Number(m.purchaseQty) || 0),
              0
            ),
            freeQty: ocrResult.medicines.reduce(
              (s, m) => s + (Number(m.freeQty) || 0),
              0
            ),
          },
          medicines: ocrResult.medicines,
          extractionMeta: {
            ...finalParsed.extractionMeta,
            method: "ocr_gemini",
            ocrUsed: true,
            detectedHeaders: ocrResult.detectedHeaders || [],
            columnMappings: ocrResult.columnMappings || {},
            lineSumAmount: Number(
              ocrResult.medicines
                .reduce((s, m) => s + (Number(m.amount) || 0), 0)
                .toFixed(2)
            ),
          },
        };
      }
    } catch (ocrErr) {
      const msg =
        ocrErr instanceof Error
          ? ocrErr.message
          : "OCR fallback did not succeed.";
      ocrNotice = msg;
      if (finalParsed.extractionMeta?.likelyScanned) {
        const code =
          ocrErr instanceof InvoiceParseError
            ? ocrErr.code
            : "SCANNED_PDF_UNREADABLE";
        throw new InvoiceParseError(code, msg);
      }
    }
  }

  const methodUsed = finalParsed.extractionMeta?.method || "native_coordinates";
  const enrichedMedicines = (finalParsed.medicines || []).map((item, idx) => {
    const scoring = scoreAndValidateRow(item, methodUsed);
    const suggestedMatches = findMedicineCandidateMatches(
      item,
      existingInventory
    );

    const exactMatch = suggestedMatches.find((m) => m.isExactMatch) || null;
    const originalSnapshot = {
      medicineName: item.medicineName,
      rawMedicineName: item.rawMedicineName || item.medicineName,
      salt: item.salt || "",
      category: item.category || "General",
      manufacturer: item.manufacturer || "",
      packSize: item.packSize || "",
      unit: item.unit || "Tablets",
      unitsPerStrip: item.unitsPerStrip || 1,
      hsnCode: item.hsnCode || "",
      batch: item.batch || "",
      expiry: item.expiry || "",
      expiryRaw: item.expiryRaw || "",
      mfgDate: item.mfgDate || "",
      purchaseQty: item.purchaseQty,
      freeQty: item.freeQty || 0,
      purchaseRate: item.purchaseRate,
      mrp: item.mrp,
      discount: item.discount,
      discountType: item.discountType || ("Percentage" as const),
      gst: item.gst,
      cgst: item.cgst,
      sgst: item.sgst,
      amount: item.amount,
    };

    return {
      ...originalSnapshot,
      rowNumber: item.rowNumber || idx + 1,
      pageNumber: item.pageNumber || 1,
      expiryIsNA: Boolean(item.expiryIsNA),
      confidence: scoring.confidence,
      fieldConfidence: scoring.fieldConfidence,
      warnings: scoring.warnings,
      validationStatus: scoring.validationStatus,
      suggestedMatches,
      matchedInventoryId: exactMatch ? exactMatch.inventoryId : null,
      importAction: exactMatch
        ? ("link_existing" as const)
        : ("create_new" as const),
      included: true,
      originalExtracted: originalSnapshot,
    };
  });

  const invoiceWarnings: string[] = [];
  const grandTotal = Number(finalParsed.invoice?.grandTotal) || 0;
  const lineSumAmount = Number(
    enrichedMedicines
      .reduce((s, m) => s + (Number(m.amount) || 0), 0)
      .toFixed(2)
  );
  let mathMismatch = false;
  if (
    grandTotal > 0 &&
    lineSumAmount > 0 &&
    Math.abs(grandTotal - lineSumAmount) > Math.max(5, grandTotal * 0.015)
  ) {
    mathMismatch = true;
    invoiceWarnings.push(
      `Sum of line amounts (₹${lineSumAmount.toLocaleString("en-IN")}) differs from printed Grand Total (₹${grandTotal.toLocaleString("en-IN")}). Values were preserved as extracted — please review.`
    );
  }
  if (ocrNotice) invoiceWarnings.push(ocrNotice);
  if (!finalParsed.invoice?.invoiceNumber) {
    invoiceWarnings.push(
      "Invoice Number could not be auto-detected — please verify."
    );
  }
  if (!finalParsed.invoice?.vendorName) {
    invoiceWarnings.push(
      "Vendor Name could not be auto-detected — please select or enter vendor."
    );
  }

  const overallConfidence =
    enrichedMedicines.length > 0
      ? Math.round(
          enrichedMedicines.reduce((s, m) => s + m.confidence, 0) /
            enrichedMedicines.length
        )
      : 0;

  return {
    invoice: {
      ...finalParsed.invoice,
      vendorId: matchedVendor ? String(matchedVendor._id) : null,
      matchedVendorName: matchedVendor?.vendorName || null,
      totalMedicines: enrichedMedicines.length,
    },
    medicines: enrichedMedicines,
    matchedVendor: matchedVendor
      ? {
          _id: String(matchedVendor._id),
          vendorName: matchedVendor.vendorName,
          gstin: matchedVendor.gstin || "",
          dlNumber: matchedVendor.dlNumber || "",
          learnedMappingsCount: Object.keys(
            matchedVendor.invoiceFormatProfile?.columnMappings || {}
          ).length,
        }
      : null,
    extractionMeta: {
      ...finalParsed.extractionMeta,
      ocrUsed,
      ocrNotice,
      overallConfidence,
      lineSumAmount,
      mathMismatch,
      warnings: invoiceWarnings,
    },
  };
}
