const XLSX = require('xlsx');
const { getRolesForSport } = require('../constants/player');

const PLAYER_TEMPLATE_HEADERS = [
  'Name',
  'Role',
  'Age',
  'Area',
  'Phone',
  'Category',
  'BasePrice',
  'PhotoURL',
];

const TEAM_TEMPLATE_HEADERS = [
  'Name',
  'ShortName',
  'OwnerName',
  'OwnerEmail',
  'OwnerPassword',
  'TotalPurse',
  'Color',
  'LogoURL',
];

/**
 * Generates an .xlsx buffer for a list of row objects or sample rows.
 */
function buildWorkbookBuffer(sheetName, rows, headers = null) {
  const wb = XLSX.utils.book_new();
  const ws = headers
    ? XLSX.utils.json_to_sheet(rows, { header: headers })
    : XLSX.utils.json_to_sheet(rows);

  // Set readable column widths
  const cols = (headers || Object.keys(rows[0] || {})).map((h) => ({
    wch: Math.max(14, String(h).length + 6),
  }));
  ws['!cols'] = cols;

  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

/**
 * Reads the first worksheet of an uploaded .xlsx or .csv buffer into raw objects.
 */
function parseSheetBuffer(buffer) {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) return [];
  const ws = wb.Sheets[firstSheetName];
  return XLSX.utils.sheet_to_json(ws, { defval: '' });
}

function normalizePhone(val) {
  return String(val ?? '')
    .replace(/\D/g, '')
    .trim();
}

function normalizeRole(val, allowedRoles = []) {
  const raw = String(val ?? '').trim().toLowerCase();
  if (!raw) return '';
  if (raw === 'batsman' || raw === 'batter') return 'Batsman';
  if (raw === 'bowler') return 'Bowler';
  if (raw === 'all-rounder' || raw === 'allrounder' || raw === 'all rounder') return 'All-rounder';
  if (raw === 'wicketkeeper' || raw === 'wicket-keeper' || raw === 'wicket keeper' || raw === 'wk') {
    return 'Wicketkeeper';
  }
  const matched = allowedRoles.find((r) => r.toLowerCase() === raw);
  return matched || String(val).trim();
}

/**
 * Validates parsed player rows against tournament rules and existing DB phone numbers.
 * Returns { summary, validRows, errorRows, allRows }.
 */
function validatePlayerRows(rawRows, tournament, existingPhonesSet) {
  const categoryMap = new Map(
    (tournament.basePriceCategories || []).map((c) => [c.code.toUpperCase(), Number(c.price)])
  );
  const allowedRoles = getRolesForSport(tournament?.sport);
  const validCategoryCodes = Array.from(categoryMap.keys());
  const seenPhones = new Set();

  const validRows = [];
  const errorRows = [];
  const allRows = [];

  rawRows.forEach((raw, idx) => {
    const rowNumber = idx + 2; // Excel row number (header is row 1)
    const errors = [];

    const name = String(raw.Name ?? raw.name ?? '').trim();
    const roleRaw = raw.Role ?? raw.role ?? '';
    const role = normalizeRole(roleRaw, allowedRoles);
    const ageRaw = raw.Age ?? raw.age ?? '';
    const area = String(raw.Area ?? raw.area ?? '').trim();
    const phone = normalizePhone(raw.Phone ?? raw.phone ?? '');
    const category = String(raw.Category ?? raw.category ?? '').trim().toUpperCase();
    const basePriceRaw = raw.BasePrice ?? raw.basePrice ?? '';
    const photo = String(raw.PhotoURL ?? raw.photo ?? raw.Photo ?? '').trim();

    if (!name) errors.push('Name is required');

    if (!role) {
      errors.push('Role is required');
    } else if (!allowedRoles.includes(role)) {
      errors.push(`Invalid Role "${roleRaw}" (allowed: ${allowedRoles.join(', ')})`);
    }

    const age = Number(ageRaw);
    if (ageRaw === '' || !Number.isFinite(age) || age < 10 || age > 70) {
      errors.push(`Invalid Age "${ageRaw}" (must be number 10-70)`);
    }

    if (!area) errors.push('Area is required');

    if (!phone || phone.length < 7 || phone.length > 15) {
      errors.push(`Invalid Phone "${raw.Phone ?? ''}" (7-15 digits required)`);
    } else {
      if (seenPhones.has(phone)) {
        errors.push(`Duplicate Phone "${phone}" inside uploaded file`);
      } else if (existingPhonesSet.has(phone)) {
        errors.push(`Phone "${phone}" already exists in database`);
      }
      seenPhones.add(phone);
    }

    if (!category) {
      errors.push('Category is required');
    } else if (!categoryMap.has(category)) {
      errors.push(`Invalid Category "${category}" (allowed: ${validCategoryCodes.join(', ')})`);
    }

    let basePrice;
    if (basePriceRaw === '' || basePriceRaw === null || basePriceRaw === undefined) {
      // Auto-fill from tournament category if omitted and category is valid
      if (categoryMap.has(category)) {
        basePrice = categoryMap.get(category);
      } else {
        errors.push('BasePrice is required');
      }
    } else {
      basePrice = Number(basePriceRaw);
      if (!Number.isFinite(basePrice) || basePrice < 0) {
        errors.push(`Invalid BasePrice "${basePriceRaw}" (must be non-negative number)`);
      }
    }

    const record = {
      rowNumber,
      name,
      role,
      age: Number.isFinite(age) ? Math.round(age) : ageRaw,
      area,
      phone,
      category,
      basePrice: Number.isFinite(basePrice) ? basePrice : basePriceRaw,
      photo,
      isValid: errors.length === 0,
      errors,
    };

    allRows.push(record);
    if (record.isValid) {
      validRows.push(record);
    } else {
      errorRows.push(record);
    }
  });

  return {
    summary: {
      total: rawRows.length,
      valid: validRows.length,
      invalid: errorRows.length,
    },
    validRows,
    errorRows,
    allRows,
  };
}

function validateTeamRows(rawRows, tournament, existingTeamNamesSet, existingEmailsSet) {
  const seenNames = new Set();
  const seenEmails = new Set();
  const validRows = [];
  const errorRows = [];
  const allRows = [];

  rawRows.forEach((raw, idx) => {
    const rowNumber = idx + 2;
    const errors = [];

    const name = String(raw.Name ?? raw.name ?? '').trim();
    const shortName = String(raw.ShortName ?? raw.shortName ?? '').trim().toUpperCase().slice(0, 6);
    const ownerName = String(raw.OwnerName ?? raw.ownerName ?? '').trim();
    const ownerEmail = String(raw.OwnerEmail ?? raw.ownerEmail ?? '').trim().toLowerCase();
    const ownerPassword = String(raw.OwnerPassword ?? raw.ownerPassword ?? 'owner123').trim();
    const totalPurseRaw = raw.TotalPurse ?? raw.totalPurse ?? tournament.teamPurse;
    const totalPurse = Number(totalPurseRaw);
    const color = String(raw.Color ?? raw.color ?? '#0ea5e9').trim() || '#0ea5e9';
    const logo = String(raw.LogoURL ?? raw.logo ?? '').trim();

    if (!name) {
      errors.push('Name is required');
    } else {
      const lower = name.toLowerCase();
      if (seenNames.has(lower)) errors.push(`Duplicate team name "${name}" in file`);
      else if (existingTeamNamesSet.has(lower)) errors.push(`Team "${name}" already exists in DB`);
      seenNames.add(lower);
    }

    if (!shortName) errors.push('ShortName is required');
    if (!ownerName) errors.push('OwnerName is required');

    if (!ownerEmail || !ownerEmail.includes('@')) {
      errors.push(`Valid OwnerEmail is required`);
    } else {
      if (seenEmails.has(ownerEmail)) errors.push(`Duplicate OwnerEmail "${ownerEmail}" in file`);
      else if (existingEmailsSet.has(ownerEmail)) errors.push(`OwnerEmail "${ownerEmail}" already exists in DB`);
      seenEmails.add(ownerEmail);
    }

    if (ownerPassword.length < 6) errors.push('OwnerPassword must be at least 6 characters');
    if (!Number.isFinite(totalPurse) || totalPurse <= 0) errors.push('TotalPurse must be a positive number');

    const record = {
      rowNumber,
      name,
      shortName,
      ownerName,
      ownerEmail,
      ownerPassword,
      totalPurse: Number.isFinite(totalPurse) ? totalPurse : totalPurseRaw,
      color,
      logo,
      isValid: errors.length === 0,
      errors,
    };

    allRows.push(record);
    if (record.isValid) validRows.push(record);
    else errorRows.push(record);
  });

  return {
    summary: { total: rawRows.length, valid: validRows.length, invalid: errorRows.length },
    validRows,
    errorRows,
    allRows,
  };
}

module.exports = {
  PLAYER_TEMPLATE_HEADERS,
  TEAM_TEMPLATE_HEADERS,
  buildWorkbookBuffer,
  parseSheetBuffer,
  validatePlayerRows,
  validateTeamRows,
  normalizePhone,
};
