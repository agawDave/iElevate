// Display labels for beneficiary profile and skill-check values.
// Keep in sync with the options on the Profile page and the skill check.

export const SEX_LABELS = { female: 'Female', male: 'Male', prefer_not_to_say: 'Prefer not to say' };

export const WORK_LABELS = {
  unemployed: 'Unemployed',
  employed: 'Employed',
  self_employed: 'Self-employed or business owner',
  student: 'Student',
};

// Highest educational attainment (users.education), in order.
export const EDUCATION_OPTIONS = [
  { value: 'elementary', label: 'Elementary' },
  { value: 'high_school', label: 'High school (Junior high)' },
  { value: 'senior_high', label: 'Senior high school' },
  { value: 'vocational', label: 'Vocational / TESDA' },
  { value: 'college_level', label: 'College level (not finished)' },
  { value: 'college_graduate', label: 'College graduate' },
  { value: 'postgraduate', label: 'Postgraduate' },
];
export const EDUCATION_LABELS = Object.fromEntries(EDUCATION_OPTIONS.map((option) => [option.value, option.label]));

// "College graduate · BS Information Technology · 2019"
export function educationText({ education, educationCourse, educationYear }) {
  return [EDUCATION_LABELS[education], educationCourse, educationYear].filter(Boolean).join(' · ');
}

// A beneficiary's own skills (their skill profile): how good they are at each.
export const OWN_SKILL_LEVELS = [
  { value: 'beginner', label: 'Beginner' },
  { value: 'good', label: 'Good' },
  { value: 'very_good', label: 'Very good' },
];
export const OWN_SKILL_LABELS = Object.fromEntries(OWN_SKILL_LEVELS.map((option) => [option.value, option.label]));

export const BAND_LABELS ={ beginner: 'Beginner', developing: 'Developing', proficient: 'Proficient', strong: 'Strong' };

export const BAND_STYLES = {
  beginner: 'bg-amber-50 text-amber-800',
  developing: 'bg-brand-50 text-brand-700',
  proficient: 'bg-emerald-50 text-emerald-800',
  strong: 'bg-emerald-100 text-emerald-900',
};

export const DEVICE_LABELS ={ computer: 'Own computer or laptop', smartphone: 'Smartphone only', none: 'No device' };

export const INTERNET_LABELS = { stable: 'Stable internet at home', slow: 'Slow or unreliable internet', none: 'No internet at home' };

// A specialist's role in ELEVATE (users.specialist_role), set by the admin.
export const SPECIALIST_ROLE_OPTIONS = [
  { value: 'lead_trainer', label: 'Lead Trainer' },
  { value: 'trainer', label: 'Trainer' },
  { value: 'facilitator', label: 'Facilitator' },
  { value: 'resource_speaker', label: 'Resource Speaker' },
];
export const SPECIALIST_ROLE_LABELS = Object.fromEntries(SPECIALIST_ROLE_OPTIONS.map((option) => [option.value, option.label]));
