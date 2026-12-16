import { jsPDF } from 'jspdf';
import { termsBlocks } from './terms';
import { tradingAsLine } from './businessName';
import QRCode from 'qrcode';
import { documentPublicUrl } from './documentLinks';
import { CRMDocument, Business, Client, UserProfile, DocumentItem } from '../types';
import { getCurrencyConfig } from './currencies';
import { adjustmentRows } from './documentAdjustments';
import { chargeLabel } from './invoiceTotals';
import { groupLines } from './catalogue';
import { formatMoney } from './format';
import { vatCodeSummary, lineVatCode, VAT_CODE_LETTER } from './vatCodes';
import { PACK_CURRENCY } from './countryPack';

export interface PdfExportOptions {
  includeBankDetails?: boolean;
  includeNotes?: boolean;
  includeFrcsBadge?: boolean;
  includeWatermark?: boolean;
  colorTheme?: string; // hex code or 'brand'
  pageSize?: 'a4' | 'letter';
}

/**
 * Helper to convert hex color to RGB tuple
 */
function hexToRgb(hex: string): [number, number, number] {
  let cleanHex = hex.replace('#', '');
  if (cleanHex.length === 3) {
    cleanHex = cleanHex.split('').map(c => c + c).join('');
  }
  const num = parseInt(cleanHex, 16);
  if (isNaN(num) || cleanHex.length !== 6) {
    return [2, 132, 199]; // default sky-600 #0284c7
  }
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

/** Brand colours that are too light to read on white (e.g. gold) are darkened for text and badges. */
function readableOnWhite([r, g, b]: [number, number, number]): [number, number, number] {
  const lin = (c: number) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const luminance = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  if (luminance <= 0.3) return [r, g, b];
  const k = Math.min(0.6, 1 - 0.3 / luminance * 0.9);
  return [Math.round(r * (1 - k)), Math.round(g * (1 - k)), Math.round(b * (1 - k))];
}

/** "#INV-1003" for "INV-1003", but no second # when the number already has one. */
export function numberLabel(documentNumber: string) {
  return String(documentNumber || '').includes('#') ? documentNumber : `#${documentNumber}`;
}

// Logos converted to PNG at their real proportions, loaded before a PDF is drawn (jsPDF can't
// fetch images itself, and only reads PNG and JPEG).
const logoCache = new Map<string, { dataUrl: string; w: number; h: number } | null>();

export async function preloadPdfLogo(url?: string): Promise<void> {
  if (!url || logoCache.has(url) || typeof Image === 'undefined') return;
  const result = await new Promise<{ dataUrl: string; w: number; h: number } | null>(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const scale = Math.min(1, 600 / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * scale)), h = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d')!.drawImage(img, 0, 0, w, h);
        resolve({ dataUrl: canvas.toDataURL('image/png'), w, h });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
  logoCache.set(url, result);
}

/**
 * Synchronously renders a crisp vector QR code onto a jsPDF document
 */
function renderVectorQrCode(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  sizeMm: number,
  color: [number, number, number] = [15, 23, 42]
): void {
  try {
    const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
    const moduleCount = qr.modules.size;
    const cellSize = sizeMm / moduleCount;

    doc.setFillColor(color[0], color[1], color[2]);
    for (let r = 0; r < moduleCount; r++) {
      for (let c = 0; c < moduleCount; c++) {
        if (qr.modules.get(r, c)) {
          // Add 0.04mm bleed to avoid anti-aliasing hairline gaps in vector rendering
          doc.rect(x + c * cellSize, y + r * cellSize, cellSize + 0.04, cellSize + 0.04, 'F');
        }
      }
    }
  } catch (err) {
    console.warn('Vector QR code generation failed:', err);
  }
}

/**
 * Generates a jsPDF instance for an Invoice, Quote, Receipt or Credit Note
 * accurately mirroring the visual layout, typography, and structure of the Bill Preview widget.
 */
export function generateDocumentPdf(
  document: CRMDocument,
  business: Business,
  client?: Client | null,
  userProfile?: UserProfile | null,
  options: PdfExportOptions = {}
): jsPDF {
  const {
    includeBankDetails = true,
    includeNotes = true,
    includeFrcsBadge = true,
    includeWatermark = true,
    colorTheme,
    pageSize = 'a4'
  } = options;

  // Initialize jsPDF (portrait, mm, a4/letter)
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: pageSize
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 15; // 15mm margins matching crisp modern sheet layout
  const contentWidth = pageWidth - margin * 2;

  // Color Palette mirroring the Bill Preview widget
  const rawTheme = colorTheme || business?.colorTheme || '#0284c7';
  const primaryRgb = readableOnWhite(hexToRgb(rawTheme));
  const slate900: [number, number, number] = [15, 23, 42];    // #0f172a
  const slate800: [number, number, number] = [30, 41, 59];    // #1e293b
  const slate700: [number, number, number] = [51, 65, 85];    // #334155
  const slate600: [number, number, number] = [71, 85, 105];   // #475569
  const slate500: [number, number, number] = [100, 116, 139]; // #64748b
  const slate400: [number, number, number] = [148, 163, 184]; // #94a3b8
  const slate200: [number, number, number] = [226, 232, 240]; // #e2e8f0 border
  const slate100: [number, number, number] = [241, 245, 249]; // #f1f5f9
  const slate50: [number, number, number] = [248, 250, 252];  // #f8fafc card bg

  const docCurrency = document.currency || userProfile?.defaultCurrency || PACK_CURRENCY;
  const currencyCfg = getCurrencyConfig(docCurrency);
  const currencySymbol = currencyCfg.symbol;

  // 1. Watermark for Paid, Cancelled, Accepted, or Draft (subtle and non-intrusive)
  if (includeWatermark) {
    doc.saveGraphicsState();
    let watermarkText = '';
    let watermarkColor: [number, number, number] = [200, 200, 200];

    if (document.status === 'paid') {
      watermarkText = 'PAID';
      watermarkColor = [16, 185, 129]; // emerald
    } else if (document.status === 'partial') {
      watermarkText = 'PARTIAL PAYMENT';
      watermarkColor = [245, 158, 11]; // amber
    } else if (document.status === 'cancelled') {
      watermarkText = 'CANCELLED / VOID';
      watermarkColor = [239, 68, 68]; // rose
    } else if (document.status === 'accepted') {
      watermarkText = 'ACCEPTED';
      watermarkColor = [99, 102, 241]; // indigo
    } else if (document.status === 'draft') {
      watermarkText = 'DRAFT';
      watermarkColor = [148, 163, 184]; // slate-400
    }

    if (watermarkText) {
      doc.setTextColor(watermarkColor[0], watermarkColor[1], watermarkColor[2]);
      doc.setFontSize(50);
      doc.setFont('helvetica', 'bold');
      doc.setGState(new (doc as any).GState({ opacity: 0.06 }));
      doc.text(watermarkText, pageWidth / 2, pageHeight / 2 + 10, {
        align: 'center',
        angle: 32
      });
    }
    doc.restoreGraphicsState();
  }

  // 2. HEADER SECTION (Two distinct non-overlapping columns matching Bill Preview)
  const headerTopY = 14;
  let currentY = headerTopY;

  // --- RIGHT COLUMN: Document Type, Number, Dates & QR Code Card ---
  const rightColRightX = pageWidth - margin;
  let rightY = headerTopY;

  // Document Type Label (e.g. "QUOTE", "TAX INVOICE", "RECEIPT", "CREDIT NOTE")
  let docTypeLabel = 'TAX INVOICE';
  if (document.type === 'quote') docTypeLabel = 'QUOTE';
  else if (document.type === 'receipt') docTypeLabel = 'RECEIPT';
  else if (document.type === 'credit_note') docTypeLabel = 'CREDIT NOTE';

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
  doc.text(docTypeLabel, rightColRightX, rightY + 3.5, { align: 'right' });
  rightY += 5;

  // Document Number (#SLD-Q-2026-0728-01)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(slate800[0], slate800[1], slate800[2]);
  doc.text(numberLabel(document.documentNumber), rightColRightX, rightY + 3.5, { align: 'right' });
  rightY += 5;

  // Issue Date
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(slate400[0], slate400[1], slate400[2]);
  const issueDateStr = document.issueDate || new Date().toISOString().split('T')[0];
  doc.text(`Issued: ${issueDateStr}`, rightColRightX, rightY + 3, { align: 'right' });
  rightY += 4;

  // Due Date (if exists)
  if (document.dueDate) {
    doc.text(`Due: ${document.dueDate}`, rightColRightX, rightY + 3, { align: 'right' });
    rightY += 4.5;
  } else {
    rightY += 1;
  }

  // QR Code Verification & Online View Card (Identical to Bill Preview)
  const qrCardW = 23;
  const qrCardH = 28;
  const qrCardX = rightColRightX - qrCardW;
  const qrCardY = rightY + 1;

  // QR Card Background & Border
  doc.setFillColor(slate50[0], slate50[1], slate50[2]);
  doc.roundedRect(qrCardX, qrCardY, qrCardW, qrCardH, 2.5, 2.5, 'F');
  doc.setDrawColor(slate200[0], slate200[1], slate200[2]);
  doc.setLineWidth(0.2);
  doc.roundedRect(qrCardX, qrCardY, qrCardW, qrCardH, 2.5, 2.5, 'D');

  // Online document URL
  const qrUrl = documentPublicUrl(document) || 'https://frilensa.com';

  // Render Crisp Vector QR Code
  const qrCodeSize = 16.5;
  const qrCodeX = qrCardX + (qrCardW - qrCodeSize) / 2;
  const qrCodeY = qrCardY + 2.4;
  renderVectorQrCode(doc, qrUrl, qrCodeX, qrCodeY, qrCodeSize, slate900);

  // Text below QR Code: "SCAN / VIEW ONLINE"
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(5);
  doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
  doc.text('SCAN TO VIEW ONLINE', qrCardX + (qrCardW / 2), qrCardY + 23.6, { align: 'center' });

  const rightColBottomY = qrCardY + qrCardH;

  // --- LEFT COLUMN: Business Logo, Name, Address, TIN & Registration ---
  const leftColX = margin;
  let leftY = headerTopY;

  let logoWidthUsed = 0;
  let logoHeightUsed = 0;
  const logoType = business?.logoType || (business?.logoUrl ? 'image' : 'symbol');
  const badge = (label: string) => {
    doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    doc.roundedRect(leftColX, leftY, 12, 12, 2.5, 2.5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text(label.slice(0, 2).toUpperCase(), leftColX + 6, leftY + 7.8, { align: 'center' });
    logoWidthUsed = 15.5;
    logoHeightUsed = 12;
  };

  if (logoType === 'image' && business?.logoUrl) {
    // Fit the logo in a 30 × 14 mm box at its own proportions.
    let img = logoCache.get(business.logoUrl) || null;
    if (!img && business.logoUrl.startsWith('data:image/')) {
      try {
        const p = doc.getImageProperties(business.logoUrl);
        img = { dataUrl: business.logoUrl, w: p.width, h: p.height };
      } catch { img = null; }
    }
    if (img) {
      try {
        const scale = Math.min(30 / img.w, 14 / img.h);
        const w = img.w * scale, h = img.h * scale;
        doc.addImage(img.dataUrl, leftColX, leftY, w, h, undefined, 'FAST');
        logoWidthUsed = w + 3.5;
        logoHeightUsed = h;
      } catch (e) {
        console.warn('PDF logo could not be drawn:', e);
        badge(business?.name || 'FJ');
      }
    } else {
      badge(business?.name || 'FJ');
    }
  } else if (logoType === 'text' && business?.logoText) {
    doc.setFillColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    const textBadgeW = Math.max(13, business.logoText.length * 3.4 + 4);
    doc.roundedRect(leftColX, leftY, textBadgeW, 10, 2, 2, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('courier', 'bold');
    doc.setFontSize(8);
    doc.text(business.logoText.toUpperCase(), leftColX + (textBadgeW / 2), leftY + 6.5, { align: 'center' });
    logoWidthUsed = textBadgeW + 3.5;
    logoHeightUsed = 10;
  } else {
    badge(business?.name || userProfile?.name || 'FJ');
  }

  const bizTextStartX = leftColX + logoWidthUsed;
  const maxBizTextWidth = 100 - logoWidthUsed; // Strictly constrained to prevent collision with right column

  // Business name, centred on the logo when it fits on one line.
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(slate800[0], slate800[1], slate800[2]);
  const businessName = business?.name || userProfile?.name || 'Frilensa Business';
  const splitBizName = doc.splitTextToSize(businessName, maxBizTextWidth);
  const nameBlockH = splitBizName.length * 5.2;
  const nameTop = leftY + Math.max(0, (logoHeightUsed - nameBlockH) / 2);
  doc.text(splitBizName, bizTextStartX, nameTop + 4.4);
  leftY += Math.max(logoHeightUsed, nameBlockH) + 4.5;

  // Registered business name: "SLEDIEN Pte Ltd trading as Vibrant"
  const tradingAs = tradingAsLine(business);
  if (tradingAs) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(slate700[0], slate700[1], slate700[2]);
    const lines = doc.splitTextToSize(tradingAs, 100);
    doc.text(lines, leftColX, leftY);
    leftY += lines.length * 3.8;
  }

  // Business Address
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(slate400[0], slate400[1], slate400[2]);
  const bizAddress = business?.address || 'Fiji';
  doc.text(bizAddress, leftColX, leftY);
  leftY += 3.8;

  // TIN Line (e.g. "TIN: 2900866768")
  const bizTin = business?.tin || userProfile?.tin || '';
  if (bizTin) {
    doc.text('TIN: ', leftColX, leftY);
    const tinLabelWidth = doc.getTextWidth('TIN: ');
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(slate700[0], slate700[1], slate700[2]);
    doc.text(bizTin, leftColX + tinLabelWidth, leftY);
    leftY += 3.8;
  }

  // Registration or Contact Line
  const extraDetails: string[] = [];
  if (business?.registrationNumber) extraDetails.push(`Reg #: ${business.registrationNumber}`);
  const bizEmail = business?.email || userProfile?.email;
  const bizPhone = business?.phone || userProfile?.phone;
  if (bizEmail) extraDetails.push(bizEmail);
  if (bizPhone) extraDetails.push(bizPhone);

  if (extraDetails.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(slate400[0], slate400[1], slate400[2]);
    const extraStr = extraDetails.join('  •  ');
    const splitExtra = doc.splitTextToSize(extraStr, 110);
    doc.text(splitExtra, leftColX, leftY);
    leftY += (splitExtra.length * 3.4);
  }

  const leftColBottomY = leftY;

  // Move past the entire header section
  currentY = Math.max(leftColBottomY, rightColBottomY) + 5;

  // 3. BILLED TO CARD (Matching the soft rounded card in Bill Preview)
  const billedToLabel = 'Billed to:';
  const clientName = client?.name || 'Client';

  // Compute text lines inside Billed To card matching BillingView preview
  const clientLines: Array<{ text: string; isBold?: boolean; isTin?: boolean }> = [];
  if (client?.email) {
    clientLines.push({ text: client.email });
  }
  if (client?.phone) {
    clientLines.push({ text: client.phone });
  }
  if (client?.tin) {
    clientLines.push({ text: `TIN: ${client.tin}`, isTin: true });
  } else if (client?.address) {
    clientLines.push({ text: client.address });
  }

  const billedToBoxPadding = 3.5;
  const billedToBoxHeight = 11 + (clientLines.length * 3.8);
  const billedToBoxY = currentY;

  // Rounded Card Background & Subtle Border
  doc.setFillColor(slate50[0], slate50[1], slate50[2]);
  doc.roundedRect(margin, billedToBoxY, contentWidth, billedToBoxHeight, 2.5, 2.5, 'F');
  doc.setDrawColor(slate200[0], slate200[1], slate200[2]);
  doc.setLineWidth(0.18);
  doc.roundedRect(margin, billedToBoxY, contentWidth, billedToBoxHeight, 2.5, 2.5, 'D');

  // Label: "Billed To:"
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(slate400[0], slate400[1], slate400[2]);
  doc.text(billedToLabel, margin + billedToBoxPadding, billedToBoxY + 4.2);

  // Client Name: Bold Slate-800
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(slate800[0], slate800[1], slate800[2]);
  doc.text(clientName, margin + billedToBoxPadding, billedToBoxY + 8.5);

  let curClientTextY = billedToBoxY + 12.2;
  clientLines.forEach(line => {
    if (line.isTin) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(slate500[0], slate500[1], slate500[2]);
      doc.text('TIN: ', margin + billedToBoxPadding, curClientTextY);
      const tinW = doc.getTextWidth('TIN: ');
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(slate700[0], slate700[1], slate700[2]);
      doc.text(line.text.replace('TIN: ', ''), margin + billedToBoxPadding + tinW, curClientTextY);
    } else {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(slate500[0], slate500[1], slate500[2]);
      doc.text(line.text, margin + billedToBoxPadding, curClientTextY);
    }
    curClientTextY += 3.8;
  });

  currentY = billedToBoxY + billedToBoxHeight + 6;

  // 4. ITEMS LIST (Matching the clean, minimalist layout from Bill Preview)
  // Header: "DESCRIPTION" on left, "TOTAL" on right with thin bottom border
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(slate400[0], slate400[1], slate400[2]);
  doc.text('DESCRIPTION', margin, currentY);
  doc.text('TOTAL', pageWidth - margin, currentY, { align: 'right' });

  currentY += 2.2;
  doc.setDrawColor(slate200[0], slate200[1], slate200[2]);
  doc.setLineWidth(0.25);
  doc.line(margin, currentY, pageWidth - margin, currentY);
  currentY += 4;

  const items = document.items && document.items.length > 0 ? document.items : [
    { id: '1', name: 'Services', quantity: 1, rate: document.subtotal || document.total, total: document.subtotal || document.total }
  ];

  const drawHeading = (text: string) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(slate500[0], slate500[1], slate500[2]);
    doc.text(text.toUpperCase(), margin, currentY);
    currentY += 5;
  };
  const drawSubtotal = (text: string, amount: number) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(slate500[0], slate500[1], slate500[2]);
    doc.text(`${text} subtotal`, pageWidth - margin - 40, currentY, { align: 'right' });
    doc.text(formatMoney(amount, docCurrency), pageWidth - margin, currentY, { align: 'right' });
    currentY += 7;
  };
  const drawnHeadings = new Set<string>();
  const subtotalFor = new Map<string, number>();
  for (const g of groupLines<DocumentItem>(items)) if (g.heading) subtotalFor.set(g.heading, g.subtotal || 0);
  // The last line of each heading, so its subtotal is printed right after it.
  const lastOfHeading = new Map<string, string>();
  for (const it of items) if (it.groupName) lastOfHeading.set(it.groupName, it.id);

  const vatSummary = vatCodeSummary({ ...document, items });
  items.forEach((item) => {
    if (item.groupName && !drawnHeadings.has(item.groupName)) { drawnHeadings.add(item.groupName); drawHeading(item.groupName); }
    const rowStartY = currentY;

    // Item Title (Bold Slate-700)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(slate700[0], slate700[1], slate700[2]);
    const splitName = doc.splitTextToSize(item.name || 'Service Item', 125);
    doc.text(splitName, margin, rowStartY);

    let rowTextOffset = splitName.length * 3.8;

    // Subtitle: "4 x FJD $1,100.00" in Slate-400 (Matching Bill Preview)
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(slate400[0], slate400[1], slate400[2]);
    const rateFormatted = `${Number(item.rate || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const subtitleText = item.kind === 'reimbursement'
      ? `Reimbursable expense${item.taxable ? '' : ', no VAT'}${item.receiptFileId ? ' · receipt available online' : ''}`
      : `${item.quantity || 1} x ${docCurrency} $${rateFormatted}`;
    doc.text(subtitleText, margin, rowStartY + rowTextOffset);
    rowTextOffset += 3.5;

    // Optional Item Description (if present)
    if (item.description) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(slate500[0], slate500[1], slate500[2]);
      const splitDesc = doc.splitTextToSize(item.description, 125);
      doc.text(splitDesc, margin, rowStartY + rowTextOffset);
      rowTextOffset += splitDesc.length * 3.4;
    }

    // Right-Aligned Item Total: Bold Slate-800
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(slate800[0], slate800[1], slate800[2]);
    const totalFormatted = `${docCurrency} $${Number(item.total || ((item.quantity || 1) * (item.rate || 0))).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    doc.text(totalFormatted, pageWidth - margin, rowStartY, { align: 'right' });
    // On a document whose lines sit under more than one VAT code, a small letter beside each line: S, Z, E or O.
    if (vatSummary && item.kind !== 'reimbursement') {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(slate400[0], slate400[1], slate400[2]);
      doc.text(VAT_CODE_LETTER[lineVatCode(document, item)], pageWidth - margin - 38, rowStartY, { align: 'right' });
    }

    const rowTotalHeight = Math.max(rowTextOffset + 1.5, 9);
    currentY = rowStartY + rowTotalHeight;

    // Hairline divider between items
    doc.setDrawColor(slate100[0], slate100[1], slate100[2]);
    doc.setLineWidth(0.18);
    doc.line(margin, currentY, pageWidth - margin, currentY);
    currentY += 3.5;
    if (item.groupName && lastOfHeading.get(item.groupName) === item.id) drawSubtotal(item.groupName, subtotalFor.get(item.groupName) || 0);
  });

  currentY += 2;

  // 5. TOTALS CALCULATION (Mirrored directly from Bill Preview widget)
  const totalsBoxWidth = 85;
  const totalsBoxX = pageWidth - margin - totalsBoxWidth;
  const financialStartY = currentY;

  // Top Border of Totals Area
  doc.setDrawColor(slate200[0], slate200[1], slate200[2]);
  doc.setLineWidth(0.25);
  doc.line(totalsBoxX, financialStartY, pageWidth - margin, financialStartY);

  let totalsY = financialStartY + 4;

  // Subtotal
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(slate500[0], slate500[1], slate500[2]);
  doc.text('Subtotal:', totalsBoxX, totalsY);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(slate700[0], slate700[1], slate700[2]);
  const subtotalFormatted = `${docCurrency} $${(document.subtotal || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  doc.text(subtotalFormatted, pageWidth - margin, totalsY, { align: 'right' });
  totalsY += 4.2;

  // Discount and rounding (lib/documentAdjustments.ts): before-tax discount here, the rest above the total.
  const adjustments = adjustmentRows(document);
  const drawAdjustment = (row: (typeof adjustments)[number]) => {
    const colour: [number, number, number] = row.key === 'rounding' ? [15, 118, 110] : [109, 40, 217];
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(colour[0], colour[1], colour[2]);
    const label = row.key === 'discount_before' ? `${row.label} before tax:` : row.key === 'discount_after' ? `${row.label} after tax:` : `${row.label}:`;
    doc.text(label, totalsBoxX, totalsY);
    doc.text(`${row.amount < 0 ? '-' : '+'}${docCurrency} $${Math.abs(row.amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, pageWidth - margin, totalsY, { align: 'right' });
    totalsY += 4.2;
  };
  adjustments.filter(row => row.key === 'discount_before').forEach(drawAdjustment);

  // Taxes (Applied taxes or Fiji VAT)
  if (document.appliedTaxes && document.appliedTaxes.length > 0) {
    document.appliedTaxes.forEach(tax => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      doc.text(`${chargeLabel(tax)}:`, totalsBoxX, totalsY);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
      doc.text(`${docCurrency} $${(tax.amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, pageWidth - margin, totalsY, { align: 'right' });
      totalsY += 4.2;
    });
  } else if (!document.isTaxExempt) {
    const vatRateVal = document.vatRate !== undefined ? document.vatRate : 12.5;
    const vatAmtVal = document.vatAmount !== undefined && document.vatAmount > 0
      ? document.vatAmount
      : ((document.subtotal || 0) * (vatRateVal / 100));

    if (vatAmtVal > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(slate500[0], slate500[1], slate500[2]);
      doc.text(`Fiji VAT (${vatRateVal}%):`, totalsBoxX, totalsY);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(slate700[0], slate700[1], slate700[2]);
      doc.text(`${docCurrency} $${vatAmtVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, pageWidth - margin, totalsY, { align: 'right' });
      totalsY += 4.2;
    }
  } else if (document.isTaxExempt) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(slate500[0], slate500[1], slate500[2]);
    doc.text('Fiji VAT:', totalsBoxX, totalsY);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(slate700[0], slate700[1], slate700[2]);
    doc.text('0.00 (Exempt)', pageWidth - margin, totalsY, { align: 'right' });
    totalsY += 4.2;
  }

  // Fees / Surcharges (if any)
  if (document.appliedFees && document.appliedFees.length > 0) {
    document.appliedFees.forEach(fee => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(5, 150, 105); // emerald-600
      const feeRateLabel = fee.rateType === 'flat' ? `$${fee.rate}` : `${fee.rate}%`;
      doc.text(`${fee.name} (${feeRateLabel}):`, totalsBoxX, totalsY);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(5, 150, 105);
      doc.text(`${docCurrency} $${(fee.amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, pageWidth - margin, totalsY, { align: 'right' });
      totalsY += 4.2;
    });
  }

  adjustments.filter(row => row.key !== 'discount_before').forEach(drawAdjustment);

  // VAT summary by code, only when the lines sit under more than one code (S Standard, Z Zero-rated, E Exempt, O Out of scope).
  if (vatSummary) {
    const money2 = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(slate500[0], slate500[1], slate500[2]);
    doc.text('VAT by code (lines before discounts):', totalsBoxX, totalsY);
    totalsY += 3.4;
    for (const row of vatSummary) {
      doc.text(`${row.letter}  ${row.label.split(' (')[0]}${row.vat > 0 ? `, VAT ${docCurrency} $${money2(row.vat)}` : ''}`, totalsBoxX, totalsY);
      doc.text(`${docCurrency} $${money2(row.net)}`, pageWidth - margin, totalsY, { align: 'right' });
      totalsY += 3.4;
    }
    totalsY += 0.8;
  }

  // Divider above Total Due
  doc.setDrawColor(slate200[0], slate200[1], slate200[2]);
  doc.setLineWidth(0.25);
  doc.line(totalsBoxX, totalsY, pageWidth - margin, totalsY);
  totalsY += 4.2;

  // Grand Total Due Row (Matching Bill Preview: "TOTAL DUE:")
  const totalLabel = document.type === 'quote' ? 'TOTAL:' : 'TOTAL DUE:';
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(slate900[0], slate900[1], slate900[2]);
  doc.text(totalLabel, totalsBoxX, totalsY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
  const totalFormatted = `${docCurrency} $${(document.total || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  doc.text(totalFormatted, pageWidth - margin, totalsY, { align: 'right' });
  totalsY += 6;

  // Receipt: money received with it that is not a sale (reimbursements, compensation). Not part of the total above and carries no VAT.
  if (document.type === 'receipt' && document.otherIncome?.length) {
    const money = (n: number) => `${docCurrency} $${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(slate500[0], slate500[1], slate500[2]);
    for (const l of document.otherIncome) {
      const label = `${l.type === 'reimbursement' ? 'Reimbursement' : 'Other income'}: ${l.description}`;
      const wrapped = doc.splitTextToSize(label, pageWidth - margin - totalsBoxX - 28) as string[];
      doc.text(wrapped, totalsBoxX, totalsY);
      doc.text(money(l.amount), pageWidth - margin, totalsY, { align: 'right' });
      totalsY += wrapped.length * 3.6 + 1;
    }
    const received = (document.total || 0) + document.otherIncome.reduce((a, l) => a + l.amount, 0);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(slate900[0], slate900[1], slate900[2]);
    doc.text('TOTAL RECEIVED:', totalsBoxX, totalsY + 1);
    doc.text(money(Math.round(received * 100) / 100), pageWidth - margin, totalsY + 1, { align: 'right' });
    totalsY += 7;
  }

  currentY = totalsY + 3;

  // Terms: a one-line summary near the total (with a link to the full terms when the business chose that), and the full terms on
  // a final page in smaller type. Both come from the terms copied onto the document when it was saved.
  const docTerms = document.terms;
  if (docTerms?.summary) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(7);
    doc.setTextColor(slate500[0], slate500[1], slate500[2]);
    const summaryLines = doc.splitTextToSize(docTerms.link ? `${docTerms.summary} Full terms: ${docTerms.link}` : docTerms.summary, contentWidth);
    doc.text(summaryLines, margin, currentY);
    currentY += summaryLines.length * 3.2 + 2;
  }
  const termsLines: { text: string; bold?: boolean }[] = [];
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  for (const b of termsBlocks(docTerms)) {
    termsLines.push({ text: b.title, bold: true });
    for (const l of doc.splitTextToSize(b.text, contentWidth) as string[]) termsLines.push({ text: l });
    termsLines.push({ text: '' });
  }
  const termsPerPage = Math.max(10, Math.floor((pageHeight - margin * 2 - 24) / 2.9));
  const termsPages = termsLines.length ? Math.ceil(termsLines.length / termsPerPage) : 0;
  const totalPages = 1 + termsPages;

  // 6. FIJI BANK & PAYMENT INSTRUCTIONS (Full width rounded card matching Bill Preview)
  if (includeBankDetails && business?.bankDetails) {
    const bankBoxX = margin;
    const bankBoxY = currentY;

    const bankLines = doc.splitTextToSize(business.bankDetails, contentWidth - 7);
    const bankBoxHeight = 8 + (bankLines.length * 3.3);

    // Bank Card (bg-slate-50 border border-slate-100 matching Bill Preview)
    doc.setFillColor(slate50[0], slate50[1], slate50[2]);
    doc.roundedRect(bankBoxX, bankBoxY, contentWidth, bankBoxHeight, 2.5, 2.5, 'F');
    doc.setDrawColor(slate200[0], slate200[1], slate200[2]);
    doc.setLineWidth(0.18);
    doc.roundedRect(bankBoxX, bankBoxY, contentWidth, bankBoxHeight, 2.5, 2.5, 'D');

    // Title: "FIJI BANK & PAYMENT INSTRUCTIONS:"
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(slate700[0], slate700[1], slate700[2]);
    doc.text('PAYMENT DETAILS:', bankBoxX + 3.5, bankBoxY + 4.5);

    // Body Lines
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(slate500[0], slate500[1], slate500[2]);
    doc.text(bankLines, bankBoxX + 3.5, bankBoxY + 8);

    currentY = bankBoxY + bankBoxHeight + 4;
  }

  // 7. TERMS & ADVICE / NOTES (Matching Bill Preview)
  if (includeNotes && document.notes) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(slate500[0], slate500[1], slate500[2]);
    doc.text('Notes:', margin, currentY);
    currentY += 3.8;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(slate400[0], slate400[1], slate400[2]);
    const notesLines = doc.splitTextToSize(document.notes, contentWidth);
    doc.text(notesLines, margin, currentY);
    currentY += (notesLines.length * 3.4) + 2;
  }

  // Attached Records indicator if present
  const proofs = (document.paymentAttachments || []).filter(a => !a.fileId);
  if (proofs.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    const proofText = `Payment proof on file: ${proofs.length} (${proofs.map(a => a.name).slice(0, 3).join(', ')})`;
    doc.text(proofText, margin, currentY);
    currentY += 4;
  }

  // 7. FOOTER: FRCS TAX COMPLIANCE & DIGITAL VERIFICATION HASH
  const footerY = pageHeight - 14;

  doc.setDrawColor(slate200[0], slate200[1], slate200[2]);
  doc.setLineWidth(0.25);
  doc.line(margin, footerY - 4, pageWidth - margin, footerY - 4);

  if (includeFrcsBadge) {
    const hash = `FRCS-FJ-${document.documentNumber}-${(bizTin || 'TAX').replace(/[^0-9]/g, '').slice(0, 6)}`;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(primaryRgb[0], primaryRgb[1], primaryRgb[2]);
    doc.text(`Ref: ${hash}`, margin, footerY);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6);
    doc.setTextColor(slate400[0], slate400[1], slate400[2]);
    doc.text(`Made with Frilensa  •  ${businessName}`, margin, footerY + 3.2);

    doc.setFontSize(6.5);
    doc.text(`Page 1 of ${totalPages}`, pageWidth - margin, footerY + 3.2, { align: 'right' });
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(slate400[0], slate400[1], slate400[2]);
    doc.text(`Made with Frilensa  •  ${businessName}`, margin, footerY);
    doc.text(`Page 1 of ${totalPages}`, pageWidth - margin, footerY, { align: 'right' });
  }

  for (let p = 0; p < termsPages; p++) {
    doc.addPage();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(slate900[0], slate900[1], slate900[2]);
    doc.text('Terms and conditions', margin, margin + 4);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(slate500[0], slate500[1], slate500[2]);
    doc.text(`${document.documentNumber}  •  ${businessName}  •  Version ${docTerms!.version}`, margin, margin + 8.5);
    let y = margin + 15;
    for (const l of termsLines.slice(p * termsPerPage, (p + 1) * termsPerPage)) {
      doc.setFont('helvetica', l.bold ? 'bold' : 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(slate500[0], slate500[1], slate500[2]);
      if (l.text) doc.text(l.text, margin, y);
      y += 2.9;
    }
    doc.setFontSize(6.5);
    doc.setTextColor(slate400[0], slate400[1], slate400[2]);
    doc.text(`Page ${p + 2} of ${totalPages}`, pageWidth - margin, pageHeight - 10, { align: 'right' });
  }

  return doc;
}

/**
 * Downloads a generated PDF document with an appropriate formatted filename
 */
export async function downloadDocumentPdf(
  document: CRMDocument,
  business: Business,
  client?: Client | null,
  userProfile?: UserProfile | null,
  options: PdfExportOptions = {}
): Promise<void> {
  await preloadPdfLogo(business?.logoType !== 'symbol' && business?.logoType !== 'text' ? business?.logoUrl : undefined);
  const doc = generateDocumentPdf(document, business, client, userProfile, options);
  const prefix = document.type === 'quote' ? 'Quote' :
                 document.type === 'receipt' ? 'Receipt' :
                 document.type === 'credit_note' ? 'CreditNote' : 'TaxInvoice';
  
  const clientSafe = client?.name ? `-${client.name.replace(/[^a-zA-Z0-9]/g, '_')}` : '';
  const filename = `${prefix}-${document.documentNumber}${clientSafe}.pdf`;

  doc.save(filename);
}

/**
 * Returns a Data URI string of the generated PDF for iframe embedding or live preview
 */
export function getDocumentPdfDataUri(
  document: CRMDocument,
  business: Business,
  client?: Client | null,
  userProfile?: UserProfile | null,
  options: PdfExportOptions = {}
): string {
  const doc = generateDocumentPdf(document, business, client, userProfile, options);
  return doc.output('datauristring');
}

/**
 * Returns base64 encoded PDF string and standardized filename for email attachments
 */
export function getDocumentPdfBase64(
  document: CRMDocument,
  business: Business,
  client?: Client | null,
  userProfile?: UserProfile | null,
  options: PdfExportOptions = {}
): { base64: string; filename: string } {
  const doc = generateDocumentPdf(document, business, client, userProfile, options);
  const prefix = document.type === 'quote' ? 'Quote' :
                 document.type === 'receipt' ? 'Receipt' :
                 document.type === 'credit_note' ? 'CreditNote' : 'TaxInvoice';
  const clientSafe = client?.name ? `-${client.name.replace(/[^a-zA-Z0-9]/g, '_')}` : '';
  const filename = `${prefix}-${document.documentNumber}${clientSafe}.pdf`;
  
  const dataUri = doc.output('datauristring');
  const base64 = dataUri.split(',')[1] || '';
  return { base64, filename };
}


