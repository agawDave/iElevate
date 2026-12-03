// The preferred setup used to match a beneficiary with the specialist
// whose situation aligns with theirs. Keep these values in sync with
// frontend/src/lib/preferredSetup.js.
const { livesAbroad } = require('./places');

const LEARNING_MODES = ['face_to_face', 'online', 'radio'];
const MODE_LABELS = {
  face_to_face: 'face-to-face sessions',
  online: 'online classes',
  radio: 'radio lessons',
};
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_LABELS = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };
const TIME_BLOCKS = ['morning', 'afternoon', 'evening'];
// The hours of each block in Philippine time, as the Preferred setup form shows them.
const TIME_BLOCK_HOURS = { morning: [8, 12], afternoon: [13, 17], evening: [18, 21] };
const AVAILABILITY_SLOTS = DAYS.flatMap((day) => TIME_BLOCKS.map((time) => `${day}-${time}`));
const DEVICE_ACCESS = ['computer', 'smartphone', 'none'];
const INTERNET_ACCESS = ['stable', 'slow', 'none'];
const MAX_BARANGAY_LENGTH = 100;

function parseList(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function cleanBarangay(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
}

// "Daang-Lungsod", "daang lungsod" and "Daang Lungsod" compare as equal.
function barangayKey(value) {
  return cleanBarangay(value)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function preferredSetupFromRow(row) {
  return {
    learningModes: parseList(row?.learning_modes).filter((mode) => LEARNING_MODES.includes(mode)),
    availability: parseList(row?.availability).filter((slot) => AVAILABILITY_SLOTS.includes(slot)),
    deviceAccess: row?.device_access || null,
    internetAccess: row?.internet_access || null,
    // Where the person is, from their Profile address. Specialists hold
    // face-to-face sessions where they are, so this is their service area too.
    barangay: row?.barangay || null,
    city: row?.city || null,
    area: row?.province || row?.state_region || null,
    country: row?.country || null,
  };
}

// A beneficiary needs a place (barangay, or city outside the Philippines)
// so face-to-face specialists can be compared.
function isComplete(setup, userType) {
  if (!setup.learningModes.length || !setup.availability.length) return false;
  if (userType === 'beneficiary') {
    return Boolean(setup.deviceAccess && setup.internetAccess
      && (setup.barangay || setup.city));
  }
  return userType === 'specialist';
}

// Online classes need a device and an internet connection. Beneficiaries
// outside the Philippines learn online only (they use iELEVATE online anyway).
function feasibleModes(setup) {
  if (!setup?.learningModes?.length) return null;
  if (livesAbroad(setup.country)) return ['online'];
  const offline = setup.deviceAccess === 'none' || setup.internetAccess === 'none';
  return setup.learningModes.filter((mode) => !(mode === 'online' && offline));
}

function uniqueValidList(value, allowed) {
  if (!Array.isArray(value)) return null;
  if (value.some((item) => !allowed.includes(item))) return null;
  return allowed.filter((item) => value.includes(item));
}

function validatePreferredSetup(body, userType, { country = null } = {}) {
  const input = body || {};
  const learningModes = uniqueValidList(input.learningModes, LEARNING_MODES);
  if (!learningModes || !learningModes.length) {
    return { error: 'Choose at least one learning mode.' };
  }
  const availability = uniqueValidList(input.availability, AVAILABILITY_SLOTS);
  if (!availability || !availability.length) {
    return { error: 'Choose at least one day and time you are available.' };
  }

  if (userType === 'beneficiary') {
    if (!DEVICE_ACCESS.includes(input.deviceAccess)) return { error: 'Tell us which device you can use.' };
    if (!INTERNET_ACCESS.includes(input.internetAccess)) return { error: 'Tell us about your internet connection.' };
    // Barangay is normally edited on the Profile; when it's left out here the
    // saved one is kept (undefined), but an empty or too-long one is rejected.
    let barangay;
    if (input.barangay !== undefined) {
      barangay = cleanBarangay(input.barangay);
      if (!barangay || barangay.length > MAX_BARANGAY_LENGTH) return { error: 'Enter your barangay.' };
    }
    const value = {
      learningModes,
      availability,
      deviceAccess: input.deviceAccess,
      internetAccess: input.internetAccess,
      barangay,
      serviceBarangays: [],
    };
    if (livesAbroad(country)) {
      if (input.deviceAccess === 'none' || input.internetAccess === 'none') {
        return { error: 'You live outside the Philippines, so you learn online. Choose the device and internet connection you can use.' };
      }
      value.learningModes = ['online'];
      return { value };
    }
    if (!feasibleModes(value).length) {
      return { error: 'Online classes need a device and an internet connection. Also choose face-to-face or radio.' };
    }
    return { value };
  }

  // Specialists' face-to-face place is their Profile address, so the barangay
  // saved from the Profile is kept (undefined) and no typed list is stored.
  return {
    value: {
      learningModes,
      availability,
      deviceAccess: null,
      internetAccess: null,
      barangay: undefined,
      serviceBarangays: [],
    },
  };
}

function joinWords(words) {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

// ["mon-morning", "wed-morning", "sat-afternoon"] -> "Mon and Wed mornings, Sat afternoon"
// All seven days of a block read "every morning"; all 21 slots "every day, all day".
function describeSlots(slots) {
  if (AVAILABILITY_SLOTS.every((slot) => slots.includes(slot))) return 'every day, all day';
  return TIME_BLOCKS
    .map((time) => {
      const days = DAYS.filter((day) => slots.includes(`${day}-${time}`)).map((day) => DAY_LABELS[day]);
      if (!days.length) return null;
      if (days.length === DAYS.length) return `every ${time}`;
      return `${joinWords(days)} ${time}${days.length > 1 ? 's' : ''}`;
    })
    .filter(Boolean)
    .join(', ');
}

// True when a session fits inside one free block, like "wed-morning" (8 AM to 12 NN).
// Free times are in Philippine time: UTC+8, with no daylight saving.
function fitsFreeTime(slots, startsAt, endsAt) {
  const start = new Date(startsAt.getTime() + 8 * 3600000);
  const day = DAYS[(start.getUTCDay() + 6) % 7];
  const from = start.getUTCHours() + start.getUTCMinutes() / 60;
  const to = from + (endsAt - startsAt) / 3600000;
  return TIME_BLOCKS.some((time) => slots.includes(`${day}-${time}`)
    && from >= TIME_BLOCK_HOURS[time][0] && to <= TIME_BLOCK_HOURS[time][1]);
}

// The preferred-setup match, out of 100: learning mode 30, schedule 50 (50 ×
// the share of the beneficiary's free times the specialist is also free) and
// distance 20 (same barangay 20, same city 10). Distance counts only when face
// to face is possible; otherwise the match is out of 80, scaled to a percent.
const SETUP_MAX = { mode: 30, schedule: 50, distance: 20 };

// Compares one beneficiary with one specialist who teaches the topic. A shared
// learning mode and at least one shared free time are required. An unknown
// preferred setup (not filled in yet) doesn't block, but earns no points.
// score is the setup match percent; setup is how it was computed:
// { percent, items: [{ key, label, detail, points, max }] }.
function evaluateMatch(learner, specialist) {
  const reasons = [];
  const items = [];

  const learnerModes = feasibleModes(learner);
  const specialistModes = specialist?.learningModes?.length ? specialist.learningModes : null;
  let sharedModes = learnerModes || specialistModes;
  const mode = { key: 'mode', label: 'Learning mode', detail: 'Not set yet', points: 0, max: SETUP_MAX.mode };
  if (learnerModes && specialistModes) {
    sharedModes = learnerModes.filter((item) => specialistModes.includes(item));
    if (!sharedModes.length) return { eligible: false, blocker: 'mode' };
    mode.points = SETUP_MAX.mode;
    mode.detail = joinWords(sharedModes.map((item) => MODE_LABELS[item]));
    reasons.push(`Offers ${mode.detail}, which you can attend`);
    const offline = learner.deviceAccess === 'none' || learner.internetAccess === 'none';
    if (offline) {
      reasons.push('You won’t need your own device or internet for these sessions');
    } else if (learner.internetAccess === 'slow' && sharedModes.length === 1 && sharedModes[0] === 'online') {
      // Online only, on slow internet at home: half.
      mode.points = SETUP_MAX.mode / 2;
      mode.detail += ' only, on slow internet';
    }
  }
  items.push(mode);

  const learnerSlots = learner?.availability?.length ? learner.availability : null;
  const specialistSlots = specialist?.availability?.length ? specialist.availability : null;
  const schedule = { key: 'schedule', label: 'Schedule', detail: 'Not set yet', points: 0, max: SETUP_MAX.schedule };
  if (learnerSlots && specialistSlots) {
    const overlap = AVAILABILITY_SLOTS.filter((slot) => learnerSlots.includes(slot) && specialistSlots.includes(slot));
    if (!overlap.length) return { eligible: false, blocker: 'schedule' };
    schedule.points = Math.round((SETUP_MAX.schedule * overlap.length) / learnerSlots.length);
    schedule.detail = `${overlap.length} of the beneficiary's ${learnerSlots.length} free times`;
    reasons.push(`Free at the same times as you: ${describeSlots(overlap)}`);
  }
  items.push(schedule);

  // Face-to-face distance from both Profile addresses. Names like "Poblacion"
  // repeat across towns, so a barangay only counts inside the same city, and a
  // city only inside the same province (or state) and country.
  const sameValue = (a, b) => Boolean(a && b && barangayKey(a) === barangayKey(b));
  if (!sharedModes || sharedModes.includes('face_to_face')) {
    const distance = { key: 'distance', label: 'Distance', detail: 'Different city', points: 0, max: SETUP_MAX.distance };
    if (sameValue(learner?.country, specialist?.country)
      && sameValue(learner?.area, specialist?.area)
      && sameValue(learner?.city, specialist?.city)) {
      if (sameValue(learner.barangay, specialist.barangay)) {
        distance.points = SETUP_MAX.distance;
        distance.detail = 'Same barangay';
        reasons.push(`Lives in your barangay, ${learner.barangay}, so face-to-face sessions are close by`);
      } else {
        distance.points = SETUP_MAX.distance / 2;
        distance.detail = 'Same city';
        reasons.push(`Lives in ${learner.city}, so face-to-face sessions are close by`);
      }
    }
    items.push(distance);
  }

  const earned = items.reduce((sum, item) => sum + item.points, 0);
  const possible = items.reduce((sum, item) => sum + item.max, 0);
  const percent = Math.round((earned / possible) * 100);
  return { eligible: true, score: percent, reasons, setup: { percent, items } };
}

function describeWaiting(topicTitle, evaluations) {
  if (!evaluations.length) return `No specialist teaches ${topicTitle} yet.`;
  const blockers = new Set(evaluations.map((evaluation) => evaluation.blocker));
  if (blockers.size === 1 && blockers.has('schedule')) {
    return `The ${topicTitle} specialists are not free at the times you chose.`;
  }
  if (blockers.size === 1 && blockers.has('mode')) {
    return `The ${topicTitle} specialists do not offer a learning mode you can attend.`;
  }
  return `No ${topicTitle} specialist fits both your schedule and your learning mode yet.`;
}

module.exports = {
  LEARNING_MODES,
  AVAILABILITY_SLOTS,
  DEVICE_ACCESS,
  INTERNET_ACCESS,
  preferredSetupFromRow,
  isComplete,
  validatePreferredSetup,
  evaluateMatch,
  describeWaiting,
  describeSlots,
  fitsFreeTime,
  cleanBarangay,
  barangayKey,
  MAX_BARANGAY_LENGTH,
};
