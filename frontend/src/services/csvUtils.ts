import type { EventGuest, GuestCategory, HouseholdRelationship } from '../types/domain';

export interface ParsedCsvGuestRow {
  rowNumber: number;
  fullName: string;
  email: string;
  phone: string;
  householdName: string;
  relationship: HouseholdRelationship;
  category: GuestCategory;
  wheelchairAccessible: boolean;
  limitedMobility: boolean;
  preferWarmSheltered: boolean;
  preferNearStage: boolean;
  preferQuieterArea: boolean;
  status: 'ready' | 'duplicate_existing' | 'duplicate_in_file' | 'invalid';
  reason?: string;
}

const VALID_CATEGORIES = new Set<GuestCategory>(['Family', 'Friends', 'Relatives', 'Colleagues', 'VIP']);
const VALID_RELATIONSHIPS = new Set<HouseholdRelationship>([
  'Representative',
  'Spouse',
  'Parent',
  'Child',
  'Sibling',
  'Grandparent',
  'Relative',
  'Friend',
  'Colleague',
]);

function normalizePhone(phone: string): string {
  return phone.replace(/[^\d]/g, '').slice(-10);
}

function normalizeBool(value: string): boolean {
  const v = value.trim().toLowerCase();
  return v === 'yes' || v === 'true' || v === '1' || v === 'y';
}

/** Minimal RFC-4180 compliant CSV parser supporting quoted fields and commas. */
export function parseCsvMatrix(text: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  const clean = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
      currentRow = [];
      currentCell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  currentRow.push(currentCell.trim());
  if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);

  return rows;
}

function findCol(headers: string[], aliases: string[]): number {
  const normalized = headers.map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  for (const alias of aliases) {
    const idx = normalized.findIndex((h) => h === alias || h.includes(alias));
    if (idx >= 0) return idx;
  }
  return -1;
}

export function analyzeGuestCsv(
  csvText: string,
  existingGuests: EventGuest[],
  existingHouseholdNames: Map<string, string>,
): ParsedCsvGuestRow[] {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length < 2) return [];

  const headers = matrix[0];
  const colName = findCol(headers, ['fullname', 'name', 'guestname']);
  const colEmail = findCol(headers, ['email', 'mail']);
  const colPhone = findCol(headers, ['phone', 'mobile', 'contact']);
  const colHousehold = findCol(headers, ['household', 'family', 'familygroup']);
  const colRel = findCol(headers, ['relationship', 'relation']);
  const colCat = findCol(headers, ['category', 'group']);
  const colWheelchair = findCol(headers, ['wheelchair', 'accessible']);
  const colMobility = findCol(headers, ['mobility', 'limitedmobility']);
  const colWarm = findCol(headers, ['warm', 'sheltered']);
  const colStage = findCol(headers, ['stage', 'nearstage']);
  const colQuiet = findCol(headers, ['quiet', 'quieter']);

  const existingEmails = new Set(
    existingGuests.map((g) => g.email?.trim().toLowerCase()).filter(Boolean) as string[],
  );
  const existingPhones = new Set(
    existingGuests.map((g) => (g.phone ? normalizePhone(g.phone) : '')).filter((p) => p.length >= 7),
  );
  const existingNameHousehold = new Set(
    existingGuests.map((g) => {
      const hName = existingHouseholdNames.get(g.householdId) ?? '';
      return `${g.fullName.trim().toLowerCase()}|${hName.trim().toLowerCase()}`;
    }),
  );

  const seenEmails = new Set<string>();
  const seenPhones = new Set<string>();
  const seenNameHousehold = new Set<string>();

  return matrix.slice(1).map((row, idx) => {
    const fullName = colName >= 0 ? row[colName] ?? '' : row[0] ?? '';
    const email = colEmail >= 0 ? (row[colEmail] ?? '').trim().toLowerCase() : '';
    const phone = colPhone >= 0 ? (row[colPhone] ?? '').trim() : '';
    const householdName =
      (colHousehold >= 0 ? row[colHousehold] : '')?.trim() || `${fullName || 'Guest'} Household`;

    const rawRel = (colRel >= 0 ? row[colRel] : '')?.trim() as HouseholdRelationship;
    const relationship: HouseholdRelationship = VALID_RELATIONSHIPS.has(rawRel) ? rawRel : 'Relative';

    const rawCat = (colCat >= 0 ? row[colCat] : '')?.trim() as GuestCategory;
    const category: GuestCategory = VALID_CATEGORIES.has(rawCat) ? rawCat : 'Family';

    const base: ParsedCsvGuestRow = {
      rowNumber: idx + 2,
      fullName: fullName.trim(),
      email,
      phone,
      householdName,
      relationship,
      category,
      wheelchairAccessible: colWheelchair >= 0 ? normalizeBool(row[colWheelchair] ?? '') : false,
      limitedMobility: colMobility >= 0 ? normalizeBool(row[colMobility] ?? '') : false,
      preferWarmSheltered: colWarm >= 0 ? normalizeBool(row[colWarm] ?? '') : false,
      preferNearStage: colStage >= 0 ? normalizeBool(row[colStage] ?? '') : false,
      preferQuieterArea: colQuiet >= 0 ? normalizeBool(row[colQuiet] ?? '') : false,
      status: 'ready',
    };

    if (base.fullName.length < 2) {
      return { ...base, status: 'invalid', reason: 'Missing or short guest name.' };
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ...base, status: 'invalid', reason: 'Invalid email format.' };
    }

    const normPhone = phone ? normalizePhone(phone) : '';
    const keyNH = `${base.fullName.toLowerCase()}|${householdName.toLowerCase()}`;

    if (
      (email && existingEmails.has(email)) ||
      (normPhone.length >= 7 && existingPhones.has(normPhone)) ||
      existingNameHousehold.has(keyNH)
    ) {
      return { ...base, status: 'duplicate_existing', reason: 'Matches an existing guest in this event.' };
    }

    if (
      (email && seenEmails.has(email)) ||
      (normPhone.length >= 7 && seenPhones.has(normPhone)) ||
      seenNameHousehold.has(keyNH)
    ) {
      return { ...base, status: 'duplicate_in_file', reason: 'Duplicate row within this CSV file.' };
    }

    if (email) seenEmails.add(email);
    if (normPhone.length >= 7) seenPhones.add(normPhone);
    seenNameHousehold.add(keyNH);

    return base;
  });
}

function escapeCsvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function exportGuestsToCsv(
  guests: EventGuest[],
  householdNames: Map<string, string>,
): string {
  const header = [
    'Full Name',
    'Household',
    'Relationship',
    'Category',
    'Email',
    'Phone',
    'Invitation Status',
    'RSVP Status',
    'Wheelchair Accessible',
    'Limited Mobility',
    'Requires Caregiver',
    'Caregiver Name',
    'Warm Sheltered',
    'Near Stage',
    'Quieter Area',
    'Special Requests',
  ];

  const lines = [header.join(',')];
  for (const g of guests) {
    lines.push(
      [
        g.fullName,
        householdNames.get(g.householdId) ?? '',
        g.relationship,
        g.category,
        g.email ?? '',
        g.phone ?? '',
        g.invitationStatus,
        g.rsvpStatus,
        g.accessibility.wheelchairAccessible ? 'Yes' : 'No',
        g.accessibility.limitedMobility ? 'Yes' : 'No',
        g.accessibility.requiresCaregiver ? 'Yes' : 'No',
        g.accessibility.caregiverName ?? '',
        g.preferences.preferWarmSheltered ? 'Yes' : 'No',
        g.preferences.preferNearStage ? 'Yes' : 'No',
        g.preferences.preferQuieterArea ? 'Yes' : 'No',
        g.accessibility.specialRequests ?? '',
      ]
        .map((cell) => escapeCsvCell(String(cell)))
        .join(','),
    );
  }
  return lines.join('\n');
}

export const SAMPLE_GUEST_CSV_TEMPLATE = [
  'Full Name,Household,Relationship,Category,Email,Phone,Wheelchair Accessible,Limited Mobility,Warm Sheltered,Near Stage,Quieter Area',
  'Aarav Joshi,Joshi Family,Representative,Friends,aarav.joshi@example.com,+91 98222 10001,No,No,No,Yes,No',
  'Neha Joshi,Joshi Family,Spouse,Friends,neha.joshi@example.com,+91 98222 10002,No,No,No,Yes,No',
  'Suresh Iyer,Iyer Household,Representative,Relatives,suresh.iyer@example.com,+91 98222 10003,Yes,Yes,Yes,No,Yes',
].join('\n');
