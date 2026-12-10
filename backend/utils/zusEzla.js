import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { XMLParser } from 'fast-xml-parser';

const execFileAsync = promisify(execFile);

export const DEFAULT_ZUS_EZLA_SOAP_URL =
  'https://pue.zus.pl:8500/ws/zus.channel.platnikRaportyZla:wsdlPlatnikRaportyZla/zus_channel_platnikRaportyZla_wsdlPlatnikRaportyZla_Port';
const DEFAULT_ZUS_SOAP_ACTION =
  'zus_channel_platnikRaportyZla_wsdlPlatnikRaportyZla_Binder_pobierzRaporty';
const DEFAULT_ZUS_B2B_HTTP_USER = 'b2b_platnik_raporty_zla';
const DEFAULT_ZUS_B2B_HTTP_PASS = 'b2b_platnik_raporty_zla';

const MAX_ZIP_ENTRIES = 200;
const MAX_ZIP_UNCOMPRESSED_BYTES = 20 * 1024 * 1024; // 20 MB zip-bomb ceiling

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  removeNSPrefix: true,
  trimValues: true,
  parseTagValue: false
});

// Precompute CRC32 table for traditional PKWARE ZipCrypto fallback
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC32_TABLE[i] = c >>> 0;
}

function crc32Byte(crc, byte) {
  return (CRC32_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)) >>> 0;
}

function makeError(message, code, status = 400) {
  const err = new Error(message);
  err.code = code;
  err.status = status;
  return err;
}

function parseExtraFieldWinZipAes(extraBuf) {
  let pos = 0;
  while (pos + 4 <= extraBuf.length) {
    const headerId = extraBuf.readUInt16LE(pos);
    const dataSize = extraBuf.readUInt16LE(pos + 2);
    pos += 4;
    if (pos + dataSize > extraBuf.length) break;
    if (headerId === 0x9901 && dataSize >= 7) {
      const aeVersion = extraBuf.readUInt16LE(pos);
      const vendor = extraBuf.subarray(pos + 2, pos + 4).toString('ascii');
      const strength = extraBuf.readUInt8(pos + 4); // 1=128, 2=192, 3=256
      const actualMethod = extraBuf.readUInt16LE(pos + 5);
      if (vendor === 'AE') {
        return { aeVersion, strength, actualMethod };
      }
    }
    pos += dataSize;
  }
  return null;
}

function decryptWinZipAes(encryptedData, password, strength) {
  if (!password) {
    throw makeError('Encrypted e-ZLA ZIP requires the ZIP encryption password.', 'ZIP_PASSWORD_REQUIRED', 400);
  }
  const keyLen = strength === 1 ? 16 : (strength === 2 ? 24 : (strength === 3 ? 32 : 0));
  const saltLen = keyLen / 2;
  if (!keyLen || encryptedData.length < saltLen + 2 + 10) {
    throw makeError('Invalid WinZip AES archive payload.', 'CORRUPT_ZIP', 400);
  }

  const salt = encryptedData.subarray(0, saltLen);
  const pwdVerify = encryptedData.subarray(saltLen, saltLen + 2);
  const ciphertext = encryptedData.subarray(saltLen + 2, encryptedData.length - 10);
  const authCode = encryptedData.subarray(encryptedData.length - 10);

  const derived = crypto.pbkdf2Sync(Buffer.from(String(password), 'utf8'), salt, 1000, keyLen * 2 + 2, 'sha1');
  const encKey = derived.subarray(0, keyLen);
  const hmacKey = derived.subarray(keyLen, keyLen * 2);
  const derivedVerify = derived.subarray(keyLen * 2, keyLen * 2 + 2);

  if (!crypto.timingSafeEqual(pwdVerify, derivedVerify)) {
    throw makeError('Incorrect e-ZLA ZIP encryption password.', 'WRONG_ZIP_PASSWORD', 400);
  }

  const expectedAuth = crypto.createHmac('sha1', hmacKey).update(ciphertext).digest().subarray(0, 10);
  if (!crypto.timingSafeEqual(authCode, expectedAuth)) {
    throw makeError('ZIP integrity check failed (wrong password or corrupted archive).', 'WRONG_ZIP_PASSWORD', 400);
  }

  // WinZip AES-CTR uses a 128-bit little-endian counter starting at 1
  const out = Buffer.allocUnsafe(ciphertext.length);
  const counter = Buffer.alloc(16);
  counter[0] = 1;
  const alg = `aes-${keyLen * 8}-ecb`;

  for (let offset = 0; offset < ciphertext.length; offset += 16) {
    const cipher = crypto.createCipheriv(alg, encKey, null);
    cipher.setAutoPadding(false);
    const keystream = cipher.update(counter);
    const blockEnd = Math.min(16, ciphertext.length - offset);
    for (let i = 0; i < blockEnd; i++) {
      out[offset + i] = ciphertext[offset + i] ^ keystream[i];
    }
    for (let j = 0; j < 16; j++) {
      counter[j] = (counter[j] + 1) & 0xff;
      if (counter[j] !== 0) break;
    }
  }

  return out;
}

function decryptZipCrypto(encryptedData, password, checkByte) {
  if (!password) {
    throw makeError('Encrypted e-ZLA ZIP requires the ZIP encryption password.', 'ZIP_PASSWORD_REQUIRED', 400);
  }
  if (encryptedData.length < 12) {
    throw makeError('Corrupted ZipCrypto archive entry.', 'CORRUPT_ZIP', 400);
  }

  let k0 = 0x12345678 >>> 0;
  let k1 = 0x23456789 >>> 0;
  let k2 = 0x34567890 >>> 0;
  const updateKeys = (b) => {
    k0 = crc32Byte(k0, b);
    k1 = (Math.imul(((k1 + (k0 & 0xff)) >>> 0), 134775813) + 1) >>> 0;
    k2 = crc32Byte(k2, (k1 >>> 24) & 0xff);
  };
  const decryptByte = () => {
    const t = ((k2 & 0xffff) | 2) >>> 0;
    return ((Math.imul(t, t ^ 1) >>> 8) & 0xff);
  };

  for (const b of Buffer.from(String(password), 'utf8')) {
    updateKeys(b);
  }

  let lastHeaderByte = 0;
  for (let i = 0; i < 12; i++) {
    const plain = encryptedData[i] ^ decryptByte();
    updateKeys(plain);
    lastHeaderByte = plain;
  }
  if (lastHeaderByte !== (checkByte & 0xff)) {
    throw makeError('Incorrect e-ZLA ZIP encryption password.', 'WRONG_ZIP_PASSWORD', 400);
  }

  const out = Buffer.allocUnsafe(encryptedData.length - 12);
  for (let i = 12; i < encryptedData.length; i++) {
    const plain = encryptedData[i] ^ decryptByte();
    updateKeys(plain);
    out[i - 12] = plain;
  }
  return out;
}

/**
 * Pure-Node ZIP extractor supporting Stored, Deflate, WinZip AES-128/192/256 (used by ZUS PUE e-ZLA),
 * and traditional PKWARE ZipCrypto — zero external CLI binaries required.
 *
 * @param {Buffer} zipBuf
 * @param {string} [password='']
 * @returns {Array<{ name: string, data: Buffer }>}
 */
export function extractZipEntries(zipBuf, password = '') {
  if (!Buffer.isBuffer(zipBuf) || zipBuf.length < 22) {
    throw makeError('Invalid ZIP file.', 'CORRUPT_ZIP', 400);
  }

  // Locate End of Central Directory (EOCD) signature 0x06054b50 from end
  const minOffset = Math.max(0, zipBuf.length - 65557);
  let eocdOffset = -1;
  for (let i = zipBuf.length - 22; i >= minOffset; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw makeError('Not a valid ZIP archive (missing EOCD header).', 'CORRUPT_ZIP', 400);
  }

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);
  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw makeError(`ZIP archive exceeds maximum allowed file count (${MAX_ZIP_ENTRIES}).`, 'ZIP_TOO_LARGE', 400);
  }

  const entries = [];
  let cursor = cdOffset;
  let totalUncompressed = 0;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > zipBuf.length || zipBuf.readUInt32LE(cursor) !== 0x02014b50) {
      throw makeError('Corrupted ZIP central directory.', 'CORRUPT_ZIP', 400);
    }
    const flags = zipBuf.readUInt16LE(cursor + 8);
    const method = zipBuf.readUInt16LE(cursor + 10);
    const modTime = zipBuf.readUInt16LE(cursor + 12);
    const crc32 = zipBuf.readUInt32LE(cursor + 16);
    const compSize = zipBuf.readUInt32LE(cursor + 20);
    const uncompSize = zipBuf.readUInt32LE(cursor + 24);
    const nameLen = zipBuf.readUInt16LE(cursor + 28);
    const extraLen = zipBuf.readUInt16LE(cursor + 30);
    const commentLen = zipBuf.readUInt16LE(cursor + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(cursor + 42);

    const rawName = zipBuf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    const cdExtra = zipBuf.subarray(cursor + 46 + nameLen, cursor + 46 + nameLen + extraLen);
    cursor += 46 + nameLen + extraLen + commentLen;

    // Skip directories and sanitize path traversal
    if (!rawName || rawName.endsWith('/')) continue;
    const safeName = path.basename(rawName.replace(/\\/g, '/'));
    if (!safeName) continue;

    if (localHeaderOffset + 30 > zipBuf.length || zipBuf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw makeError('Corrupted ZIP local header.', 'CORRUPT_ZIP', 400);
    }
    const localNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
    const localExtra = zipBuf.subarray(localHeaderOffset + 30 + localNameLen, localHeaderOffset + 30 + localNameLen + localExtraLen);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > zipBuf.length) {
      throw makeError('Truncated ZIP entry data.', 'CORRUPT_ZIP', 400);
    }

    totalUncompressed += uncompSize;
    if (totalUncompressed > MAX_ZIP_UNCOMPRESSED_BYTES) {
      throw makeError('ZIP archive exceeds 20 MB uncompressed safety ceiling.', 'ZIP_TOO_LARGE', 400);
    }

    const rawPayload = zipBuf.subarray(dataStart, dataEnd);
    const isEncrypted = (flags & 0x01) !== 0;
    let effectiveMethod = method;
    let decryptedPayload = rawPayload;

    if (method === 99) {
      const aesInfo = parseExtraFieldWinZipAes(localExtra) || parseExtraFieldWinZipAes(cdExtra);
      if (!aesInfo) {
        throw makeError('Missing WinZip AES metadata in encrypted ZIP.', 'CORRUPT_ZIP', 400);
      }
      decryptedPayload = decryptWinZipAes(rawPayload, password, aesInfo.strength);
      effectiveMethod = aesInfo.actualMethod;
    } else if (isEncrypted) {
      const checkByte = (flags & 0x08) !== 0 ? ((modTime >>> 8) & 0xff) : ((crc32 >>> 24) & 0xff);
      decryptedPayload = decryptZipCrypto(rawPayload, password, checkByte);
    }

    let plainBuf;
    if (effectiveMethod === 0) {
      plainBuf = decryptedPayload;
    } else if (effectiveMethod === 8) {
      try {
        plainBuf = zlib.inflateRawSync(decryptedPayload, { maxOutputLength: MAX_ZIP_UNCOMPRESSED_BYTES });
      } catch {
        throw makeError(
          isEncrypted ? 'Failed to decompress ZIP entry (check ZIP password).' : 'Corrupted deflate stream in ZIP.',
          isEncrypted ? 'WRONG_ZIP_PASSWORD' : 'CORRUPT_ZIP',
          400
        );
      }
    } else {
      throw makeError(`Unsupported ZIP compression method (${effectiveMethod}).`, 'UNSUPPORTED_COMPRESSION', 400);
    }

    entries.push({ name: safeName, data: plainBuf });
  }

  return entries;
}

export function normalizeEzlaDate(raw) {
  const s = String(raw || '').trim().split(/[T\s]/)[0];
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{2})[.\-/](\d{2})[.\-/](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  const ymdDot = s.match(/^(\d{4})[.\-/](\d{2})[.\-/](\d{2})$/);
  if (ymdDot) return `${ymdDot[1]}-${ymdDot[2]}-${ymdDot[3]}`;
  return '';
}

function normalizeCertNumber(seria, numer, combined = '') {
  const raw = combined || `${String(seria || '').trim()}${String(numer || '').trim()}`;
  return raw.replace(/\s+/g, '').toUpperCase();
}

function inferBenefitCode(rawType = '', rawCodes = '') {
  const txt = `${rawType} ${rawCodes}`.toLowerCase();
  if (txt.includes('314') || txt.includes('wypadk') || txt.includes('wypadek') || txt.includes('accident')) return '314';
  if (txt.includes('312') || txt.includes('opiek') || txt.includes('care')) return '312';
  if (txt.includes('311') || txt.includes('macierzy') || txt.includes('matern')) return '311';
  return '313';
}

function isCancelledStatus(statusVal, czyAnulowane) {
  const s = String(statusVal || '').toLowerCase();
  const a = String(czyAnulowane || '').toLowerCase();
  return (
    s.includes('anulow') ||
    s.includes('cancel') ||
    a === 'tak' ||
    a === 'true' ||
    a === '1'
  );
}

function buildSickLeaveRecord({
  start,
  end,
  certificateNumber = '',
  benefitCode = '313',
  status = 'active',
  source = 'manual',
  notes = ''
}) {
  const normStart = normalizeEzlaDate(start);
  const normEnd = normalizeEzlaDate(end || start);
  if (!normStart || !normEnd || normEnd < normStart) return null;
  const cert = normalizeCertNumber('', '', certificateNumber);
  return {
    id: cert ? `ezla_${cert}` : `l4_${normStart}_${normEnd}`,
    start: normStart,
    end: normEnd,
    eligibleForBenefit: true,
    certificateNumber: cert,
    benefitCode: ['311', '312', '313', '314'].includes(String(benefitCode)) ? String(benefitCode) : '313',
    source,
    status: status === 'cancelled' ? 'cancelled' : 'active',
    notes: String(notes || '').trim()
  };
}

/**
 * Recursively extracts all e-ZLA records from a ZUS PUE XML report string.
 */
export function parseEzlaXml(xmlText, source = 'ezla_xml') {
  const text = String(xmlText || '').replace(/^\uFEFF/, '').trim();
  if (!text) return [];
  const parsed = xmlParser.parse(text);
  const results = [];

  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }

    // Match ZUS official <daneDokumentu> or <dokumentEzla> / <dokumentyEzla> / <zaswiadczenie>
    const doc = node.daneDokumentu || node;
    const okres = doc.okresZwolnienia || doc.okresNiezdolnosci || doc;
    const startRaw = okres?.dataOd || okres?.okresOd || doc.dataOd || doc.niezdolnoscOd;
    const endRaw = okres?.dataDo || okres?.okresDo || doc.dataDo || doc.niezdolnoscDo;

    if (startRaw && endRaw) {
      const cert = normalizeCertNumber(
        doc.seria || doc.seriaZaswiadczenia,
        doc.numer || doc.numerZaswiadczenia,
        doc.seriaINumer || doc.numerDokumentu
      );
      const cancelled = isCancelledStatus(doc.status || doc.statusDokumentu, doc.czyAnulowane);
      const code = inferBenefitCode(
        doc.rodzajZwolnienia || doc.typDokumentu || '',
        JSON.stringify(doc.kodyLiterowe || doc.kodLiterowy || '')
      );
      const rec = buildSickLeaveRecord({
        start: startRaw,
        end: endRaw,
        certificateNumber: cert,
        benefitCode: code,
        status: cancelled ? 'cancelled' : 'active',
        source,
        notes: doc.status ? `ZUS status: ${doc.status}` : ''
      });
      if (rec) {
        results.push(rec);
        return; // don't re-traverse child nodes of this matched document
      }
    }

    for (const val of Object.values(node)) {
      if (val && typeof val === 'object') visit(val);
    }
  };

  visit(parsed);
  return mergeSickLeavePeriods([], results).periods;
}

function splitCsvLine(line, delimiter) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

/**
 * Parses PUE ZUS / eZUS e-ZLA CSV export (semicolon or comma delimited, PL or EN headers).
 */
export function parseEzlaCsv(csvText, source = 'ezla_csv') {
  const clean = String(csvText || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = clean.split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];

  // Find header line (PUE CSVs occasionally include a title line before column headers)
  let headerIdx = 0;
  let delimiter = ';';
  for (let i = 0; i < Math.min(lines.length, 6); i++) {
    const l = lines[i].toLowerCase();
    if ((l.includes('data od') || l.includes('okres') || l.includes('start') || l.includes('niezdoln')) &&
        (l.includes('data do') || l.includes('end') || l.includes('seria') || l.includes('numer'))) {
      headerIdx = i;
      delimiter = (lines[i].split(';').length >= lines[i].split(',').length) ? ';' : ',';
      break;
    }
  }

  const headers = splitCsvLine(lines[headerIdx], delimiter).map(h => h.toLowerCase());
  const findCol = (patterns) => headers.findIndex(h => patterns.some(p => h.includes(p)));

  const colSeria = findCol(['seria']);
  const colNumer = findCol(['numer', 'nr zaświadczenia', 'nr zaswiadczenia', 'certificate']);
  const colSeriaNumer = findCol(['seria i numer', 'seria/numer', 'nr e-zla']);
  const colStart = findCol(['niezdolność od', 'niezdolnosc od', 'zwolnienie od', 'okres zwolnienia od', 'data od', 'start']);
  const colEnd = findCol(['niezdolność do', 'niezdolnosc do', 'zwolnienie do', 'okres zwolnienia do', 'data do', 'end']);
  const colStatus = findCol(['status', 'anulow']);
  const colType = findCol(['rodzaj', 'typ', 'kod', 'benefit']);

  if (colStart === -1 || colEnd === -1) return [];

  const records = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i], delimiter);
    if (cols.length <= Math.max(colStart, colEnd)) continue;
    const combinedCert = colSeriaNumer !== -1
      ? cols[colSeriaNumer]
      : normalizeCertNumber(colSeria !== -1 ? cols[colSeria] : '', colNumer !== -1 ? cols[colNumer] : '');
    const statusVal = colStatus !== -1 ? cols[colStatus] : '';
    const typeVal = colType !== -1 ? cols[colType] : '';
    const rec = buildSickLeaveRecord({
      start: cols[colStart],
      end: cols[colEnd],
      certificateNumber: combinedCert,
      benefitCode: inferBenefitCode(typeVal, ''),
      status: isCancelledStatus(statusVal, '') ? 'cancelled' : 'active',
      source,
      notes: statusVal ? `PUE CSV: ${statusVal}` : ''
    });
    if (rec) records.push(rec);
  }

  return mergeSickLeavePeriods([], records).periods;
}

/**
 * Extracts e-ZLA records from plain text obtained from a PUE ZUS e-ZLA PDF confirmation.
 */
export function parseEzlaPdfText(pdfText, source = 'ezla_pdf') {
  const text = String(pdfText || '').replace(/\s+/g, ' ').trim();
  if (!text) return [];

  const certMatch =
    text.match(/(?:Seria\s+i\s+numer|Nr\s+zaświadczenia|Zaświadczenie\s+lekarskie\s+(?:e-ZLA\s+)?nr|e-ZLA)\s*[:#]?\s*([A-Z]{2}\s*\d{5,9})/i) ||
    text.match(/\b([A-Z]{2}\s?\d{7,9})\b/);
  const cert = certMatch ? normalizeCertNumber('', '', certMatch[1]) : '';

  const rangePatterns = [
    /(?:Okres\s+niezdolności\s+do\s+pracy|Okres\s+zwolnienia|Niezdolność\s+do\s+pracy|Zwolnienie\s+lekarskie)[^0-9]{0,40}(?:od\s*)?(\d{2}[.\-/]\d{2}[.\-/]\d{4}|\d{4}-\d{2}-\d{2})\s*(?:do|[-–—])\s*(\d{2}[.\-/]\d{2}[.\-/]\d{4}|\d{4}-\d{2}-\d{2})/gi,
    /(?:od\s+dnia|od)\s+(\d{2}[.\-/]\d{2}[.\-/]\d{4}|\d{4}-\d{2}-\d{2})\s+(?:do\s+dnia|do)\s+(\d{2}[.\-/]\d{2}[.\-/]\d{4}|\d{4}-\d{2}-\d{2})/gi
  ];

  const records = [];
  const cancelled = /anulowan/i.test(text);
  const benefitCode = inferBenefitCode(text, '');

  for (const re of rangePatterns) {
    let m;
    while ((m = re.exec(text)) !== null) {
      const rec = buildSickLeaveRecord({
        start: m[1],
        end: m[2],
        certificateNumber: cert,
        benefitCode,
        status: cancelled ? 'cancelled' : 'active',
        source,
        notes: 'Imported from e-ZLA PDF'
      });
      if (rec) records.push(rec);
    }
    if (records.length > 0) break;
  }

  return mergeSickLeavePeriods([], records).periods;
}

async function extractTextFromPdfBuffer(pdfBuffer, backendDir) {
  const pythonBin = fs.existsSync(path.join(backendDir, '.venv', 'bin', 'python'))
    ? path.join(backendDir, '.venv', 'bin', 'python')
    : 'python3';
  const tmpFile = path.join(os.tmpdir(), `ezla_${crypto.randomBytes(8).toString('hex')}.pdf`);
  fs.writeFileSync(tmpFile, pdfBuffer);
  try {
    const pyCode =
      'import sys\nfrom pypdf import PdfReader\nr = PdfReader(sys.argv[1])\nprint("\\n".join((p.extract_text() or "") for p in r.pages))\n';
    const { stdout } = await execFileAsync(pythonBin, ['-c', pyCode, tmpFile], {
      timeout: 15000,
      maxBuffer: 4 * 1024 * 1024
    });
    return stdout || '';
  } finally {
    try { fs.unlinkSync(tmpFile); } catch { /* ignore cleanup errors */ }
  }
}

/**
 * Multi-format e-ZLA importer (ZIP, XML, CSV, PDF).
 */
export async function parseEzlaBuffer({ buffer, filename = '', mimeType = '', zipPassword = '', backendDir = process.cwd() }) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw makeError('Uploaded file is empty.', 'EMPTY_FILE', 400);
  }
  const lowerName = String(filename || '').toLowerCase();
  const lowerMime = String(mimeType || '').toLowerCase();
  const isPdf = lowerName.endsWith('.pdf') || lowerMime.includes('pdf') || buffer.subarray(0, 4).toString('ascii') === '%PDF';
  const isZip = lowerName.endsWith('.zip') || lowerMime.includes('zip') || (buffer[0] === 0x50 && buffer[1] === 0x4b);
  const isXml = lowerName.endsWith('.xml') || lowerMime.includes('xml');

  if (isZip) {
    const entries = extractZipEntries(buffer, zipPassword);
    const all = [];
    const warnings = [];
    for (const entry of entries) {
      const n = entry.name.toLowerCase();
      if (n.endsWith('.xml')) {
        all.push(...parseEzlaXml(entry.data.toString('utf8'), 'ezla_xml'));
      } else if (n.endsWith('.csv')) {
        all.push(...parseEzlaCsv(entry.data.toString('utf8'), 'ezla_csv'));
      } else if (n.endsWith('.pdf')) {
        try {
          const txt = await extractTextFromPdfBuffer(entry.data, backendDir);
          all.push(...parseEzlaPdfText(txt, 'ezla_pdf'));
        } catch (err) {
          warnings.push(`Skipped PDF ${entry.name}: ${err.message}`);
        }
      }
    }
    return { periods: mergeSickLeavePeriods([], all).periods, warnings };
  }

  if (isPdf) {
    const txt = await extractTextFromPdfBuffer(buffer, backendDir);
    return { periods: parseEzlaPdfText(txt, 'ezla_pdf'), warnings: [] };
  }

  const textContent = buffer.toString('utf8');
  if (isXml || textContent.trim().startsWith('<')) {
    return { periods: parseEzlaXml(textContent, 'ezla_xml'), warnings: [] };
  }

  return { periods: parseEzlaCsv(textContent, 'ezla_csv'), warnings: [] };
}

/**
 * Merges incoming L4/e-ZLA periods into existing periods:
 * - Deduplicates by certificateNumber (preferred) or start+end+benefitCode.
 * - Preserves user's manual eligibleForBenefit override on existing records.
 * - Updates status to 'cancelled' if ZUS later cancels an existing e-ZLA.
 */
export function mergeSickLeavePeriods(existingList = [], incomingList = []) {
  const existing = Array.isArray(existingList) ? existingList.map(p => ({ ...p })) : [];
  const byCert = new Map();
  const bySpan = new Map();

  existing.forEach((p, idx) => {
    const cert = normalizeCertNumber('', '', p.certificateNumber);
    if (cert) byCert.set(cert, idx);
    if (p.start && p.end) bySpan.set(`${p.start}|${p.end}`, idx);
  });

  let added = 0;
  let updated = 0;
  let cancelled = 0;

  for (const raw of (Array.isArray(incomingList) ? incomingList : [])) {
    if (!raw || !raw.start || !raw.end) continue;
    const cert = normalizeCertNumber('', '', raw.certificateNumber);
    const spanKey = `${raw.start}|${raw.end}`;
    let matchIdx = cert && byCert.has(cert) ? byCert.get(cert) : (bySpan.has(spanKey) ? bySpan.get(spanKey) : -1);

    if (matchIdx !== -1) {
      const cur = existing[matchIdx];
      const nextStatus = raw.status === 'cancelled' ? 'cancelled' : (cur.status || 'active');
      const changed =
        cur.status !== nextStatus ||
        (cert && !cur.certificateNumber) ||
        cur.start !== raw.start ||
        cur.end !== raw.end;
      existing[matchIdx] = {
        ...cur,
        start: raw.start,
        end: raw.end,
        certificateNumber: cert || cur.certificateNumber || '',
        benefitCode: cur.benefitCode || raw.benefitCode || '313',
        status: nextStatus,
        // Preserve explicit user eligibleForBenefit=false override
        eligibleForBenefit: cur.eligibleForBenefit === false ? false : (raw.eligibleForBenefit !== false)
      };
      if (nextStatus === 'cancelled' && cur.status !== 'cancelled') cancelled++;
      else if (changed) updated++;
    } else {
      const newIdx = existing.length;
      const entry = {
        id: raw.id || (cert ? `ezla_${cert}` : `l4_${raw.start}_${raw.end}`),
        start: raw.start,
        end: raw.end,
        eligibleForBenefit: raw.eligibleForBenefit !== false,
        certificateNumber: cert,
        benefitCode: raw.benefitCode || '313',
        source: raw.source || 'manual',
        status: raw.status === 'cancelled' ? 'cancelled' : 'active',
        notes: raw.notes || ''
      };
      existing.push(entry);
      if (cert) byCert.set(cert, newIdx);
      bySpan.set(spanKey, newIdx);
      added++;
      if (entry.status === 'cancelled') cancelled++;
    }
  }

  existing.sort((a, b) => String(a.start || '').localeCompare(String(b.start || '')));
  return { periods: existing, added, updated, cancelled };
}

function escapeXml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function clampDataOdLast29Days(requestedDataOd = '') {
  const now = new Date();
  const minDate = new Date(now.getTime() - 29 * 86400000);
  const minYmd = minDate.toISOString().slice(0, 10);
  const todayYmd = now.toISOString().slice(0, 10);
  const clean = normalizeEzlaDate(requestedDataOd);
  if (!clean || clean < minYmd) return minYmd;
  if (clean > todayYmd) return todayYmd;
  return clean;
}

export function buildZusPobierzRaportySoapEnvelope({ login, servicePass, nip, dataOd }) {
  const cleanNip = String(nip || '').replace(/\D/g, '');
  return `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:zus="http://zus/zus.channel.platnikRaportyZla:wsdlPlatnikRaportyZla">
  <soapenv:Header/>
  <soapenv:Body>
    <zus:PobierzRaporty>
      <login>${escapeXml(login)}</login>
      <haslo>${escapeXml(servicePass)}</haslo>
      <nip>${escapeXml(cleanNip)}</nip>
      <dataOd>${escapeXml(dataOd)}</dataOd>
    </zus:PobierzRaporty>
  </soapenv:Body>
</soapenv:Envelope>`;
}

/**
 * Calls official ZUS PUE / eZUS B2B SOAP endpoint (zus.channel.platnikRaportyZla:PobierzRaporty),
 * decrypts returned base64 AES-256 ZIP report packages using zipPass, and extracts all e-ZLA XML records.
 */
export async function fetchPueZusEzlaReports({
  login,
  servicePass,
  nip,
  zipPass,
  dataOd = '',
  endpointUrl = process.env.ZUS_EZLA_SOAP_URL || DEFAULT_ZUS_EZLA_SOAP_URL,
  fetchImpl = globalThis.fetch,
  backendDir = process.cwd()
}) {
  const cleanNip = String(nip || '').replace(/\D/g, '');
  if (!login || !servicePass) {
    throw makeError('PUE ZUS e-ZLA B2B login and service password are required.', 'MISSING_CREDENTIALS', 400);
  }
  if (cleanNip.length !== 10) {
    throw makeError('Valid 10-digit NIP is required for PUE ZUS e-ZLA sync.', 'INVALID_NIP', 400);
  }

  const effectiveDataOd = clampDataOdLast29Days(dataOd);
  const soapBody = buildZusPobierzRaportySoapEnvelope({
    login: String(login).trim(),
    servicePass: String(servicePass),
    nip: cleanNip,
    dataOd: effectiveDataOd
  });

  const httpUser = process.env.ZUS_EZLA_HTTP_USER || DEFAULT_ZUS_B2B_HTTP_USER;
  const httpPass = process.env.ZUS_EZLA_HTTP_PASS || DEFAULT_ZUS_B2B_HTTP_PASS;
  const authHeader = `Basic ${Buffer.from(`${httpUser}:${httpPass}`).toString('base64')}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  let resp;
  let respText = '';
  try {
    resp = await fetchImpl(endpointUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
        'SOAPAction': `"${DEFAULT_ZUS_SOAP_ACTION}"`,
        'Authorization': authHeader
      },
      body: soapBody,
      signal: controller.signal
    });
    respText = await resp.text();
  } catch (err) {
    throw makeError(
      err?.name === 'AbortError'
        ? 'Connection to PUE ZUS (pue.zus.pl:8500) timed out.'
        : `Could not reach PUE ZUS B2B service: ${err?.message || 'network error'}`,
      'ZUS_NETWORK_ERROR',
      502
    );
  } finally {
    clearTimeout(timer);
  }

  if (!resp.ok && !respText.includes('Envelope')) {
    throw makeError(`PUE ZUS returned HTTP ${resp.status}.`, 'ZUS_HTTP_ERROR', 502);
  }

  let parsed;
  try {
    parsed = xmlParser.parse(respText);
  } catch {
    throw makeError('Invalid SOAP XML response from PUE ZUS.', 'ZUS_INVALID_XML', 502);
  }

  const body = parsed?.Envelope?.Body || parsed?.Body || parsed;
  const fault = body?.Fault;
  if (fault) {
    throw makeError(
      `PUE ZUS SOAP Fault: ${fault.faultstring || fault.Reason?.Text || 'Unknown SOAP fault'}`,
      'ZUS_SOAP_FAULT',
      502
    );
  }

  const respNode =
    body?.PobierzRaportyResponse ||
    body?.pobierzRaportyResponse ||
    Object.values(body || {}).find(v => v && typeof v === 'object' && ('kod' in v || 'Kod' in v || 'raporty' in v || 'Raporty' in v)) ||
    {};

  const zusCode = String(respNode.kod ?? respNode.Kod ?? '0').trim();
  const zusMessage = String(respNode.opis ?? respNode.Opis ?? '').trim();

  if (zusCode !== '0') {
    const codeHints = {
      '100': 'Date range exceeds ZUS 30-day lookback window.',
      '101': 'Invalid PUE ZUS B2B login, service password, or NIP.',
      '200': 'Temporary ZUS PUE internal server error. Retry later.'
    };
    throw makeError(
      `PUE ZUS error ${zusCode}: ${zusMessage || codeHints[zusCode] || 'Rejected by ZUS.'}`,
      `ZUS_CODE_${zusCode}`,
      zusCode === '101' ? 401 : 502
    );
  }

  const rawReportsNode = respNode.raporty ?? respNode.Raporty ?? [];
  let reportItems = [];
  if (Array.isArray(rawReportsNode)) {
    reportItems = rawReportsNode;
  } else if (rawReportsNode && typeof rawReportsNode === 'object') {
    if (rawReportsNode.raport || rawReportsNode.Raport) {
      const inner = rawReportsNode.raport || rawReportsNode.Raport;
      reportItems = Array.isArray(inner) ? inner : [inner];
    } else if (rawReportsNode.zawartosc || rawReportsNode.Zawartosc) {
      reportItems = [rawReportsNode];
    }
  }

  const allPeriods = [];
  const warnings = [];
  let reportCount = 0;

  for (const item of reportItems) {
    const b64 = String(item?.zawartosc || item?.Zawartosc || '').replace(/\s+/g, '');
    if (!b64) continue;
    reportCount++;
    const zipBuf = Buffer.from(b64, 'base64');
    const parsedZip = await parseEzlaBuffer({
      buffer: zipBuf,
      filename: 'raport_ezla.zip',
      mimeType: 'application/zip',
      zipPassword: zipPass,
      backendDir
    });
    for (const p of parsedZip.periods) {
      allPeriods.push({ ...p, source: 'pue_soap' });
    }
    if (parsedZip.warnings?.length) warnings.push(...parsedZip.warnings);
  }

  return {
    zusCode,
    zusMessage: zusMessage || 'SUKCES',
    dataOd: effectiveDataOd,
    reportCount,
    periods: mergeSickLeavePeriods([], allPeriods).periods,
    warnings
  };
}
